import type { PDFDocumentProxy } from "pdfjs-dist";
import React, { useEffect, useState } from "react";

import { IonContent, IonPage } from "@ionic/react";

import { PDFJSModules, getPDFAssetOptions, loadPDFJS } from "@lib/preview/pdf/pdfjs";

import PDFDocumentView from "@components/explorer/preview/PDFDocumentView";

import { makePDF } from "../../test/make-pdf";

const TestPage: React.FC = () => {
    // States
    const [loaded, setLoaded] = useState<{ modules: PDFJSModules; document: PDFDocumentProxy } | null>(null);

    // Effects
    useEffect(() => {
        let cancelled = false;
        let release = () => {};

        /* async */ (async () => {
            const modules = await loadPDFJS();
            if (cancelled) {
                return;
            }

            const { worker, port } = modules.createWorker();
            const task = modules.pdfjs.getDocument({
                data: makePDF(5, { link: "https://example.com/" }),
                worker,
                ...getPDFAssetOptions(),
            });
            release = () => {
                /* async */ task.destroy().finally(() => {
                    worker.destroy();
                    port.terminate();
                });
            };

            const document = await task.promise;
            if (!cancelled) {
                setLoaded({ modules, document });
            }
        })().catch(console.error);

        return () => {
            cancelled = true;
            release();
        };
    }, []);

    // Render
    return (
        <IonPage>
            <IonContent className="ion-padding">
                <h1>Test Page</h1>
                <hr />
                <IonContent scrollY={false}>
                    {loaded && <PDFDocumentView modules={loaded.modules} document={loaded.document} />}
                </IonContent>
            </IonContent>
        </IonPage>
    );
};

export default TestPage;
