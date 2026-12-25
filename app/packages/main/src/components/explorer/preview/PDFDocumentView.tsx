import type { PDFDocumentProxy } from "pdfjs-dist";
import type { PDFViewer } from "pdfjs-dist/web/pdf_viewer.mjs";
import React, { useEffect, useRef, useState } from "react";

import { IonButton, IonIcon } from "@ionic/react";
import { add, remove, swapHorizontalOutline } from "ionicons/icons";

import { PDFJSModules } from "@lib/preview/pdf/pdfjs";
import { attachZoomGestures } from "@lib/preview/pdf/zoom-gestures";

/** The scale presets which depend on the size of the container */
const RELATIVE_SCALES = new Set(["page-width", "page-fit", "auto"]);

interface ContainerProps {
    modules: PDFJSModules;
    document: PDFDocumentProxy;
}

const PDFDocumentView: React.FC<ContainerProps> = ({ modules, document }) => {
    // States
    const [pageNum, setPageNum] = useState(1);
    const [pageNumInput, setPageNumInput] = useState<string | null>(null);

    // References
    const containerRef = useRef<HTMLDivElement>(null);
    const viewerRef = useRef<PDFViewer | null>(null);

    // Effects
    useEffect(() => {
        const { pdfjs, viewer } = modules;
        const container = containerRef.current!;
        const controller = new AbortController();

        const eventBus = new viewer.EventBus();
        const linkService = new viewer.PDFLinkService({ eventBus });
        linkService.externalLinkEnabled = false;
        const options = {
            container,
            eventBus,
            linkService,
            annotationMode: pdfjs.AnnotationMode.ENABLE, // Show form fields, but don't let them be filled
            annotationEditorMode: pdfjs.AnnotationEditorType.DISABLE,
            abortSignal: controller.signal, // Missing from the type declarations
        };
        const pdfViewer = new viewer.PDFViewer(options);
        linkService.setViewer(pdfViewer);
        attachZoomGestures(pdfjs, pdfViewer, container, controller.signal);
        viewerRef.current = pdfViewer;

        eventBus.on("pagesinit", () => (pdfViewer.currentScaleValue = "page-width"));
        eventBus.on("pagechanging", (e: { pageNumber: number }) => setPageNum(e.pageNumber));

        pdfViewer.setDocument(document);
        linkService.setDocument(document);

        // Keep fitting the pages as the container changes size (e.g., when the screen is rotated)
        const resizeObserver = new ResizeObserver(() => {
            const scale = pdfViewer.currentScaleValue;
            if (container.clientWidth > 0 && RELATIVE_SCALES.has(scale)) {
                pdfViewer.currentScaleValue = scale;
            }
        });
        resizeObserver.observe(container);

        return () => {
            resizeObserver.disconnect();
            controller.abort();
            viewerRef.current = null;
            pdfViewer.setDocument(null as unknown as PDFDocumentProxy);
            linkService.setDocument(null as unknown as PDFDocumentProxy);
        };
    }, [modules, document]);

    // Functions
    function goToTypedPage() {
        const number = parseInt(pageNumInput ?? "");
        if (viewerRef.current && !Number.isNaN(number)) {
            viewerRef.current.currentPageNumber = Math.min(Math.max(number, 1), document.numPages);
        }
        setPageNumInput(null);
    }

    // Render
    return (
        <div className="flex h-full flex-col">
            <div className="flex items-center justify-between gap-2 px-2">
                <div className="flex items-center gap-1 text-sm">
                    <input
                        className="w-14 rounded border border-neutral-500/50 bg-transparent px-1 py-0.5 text-center"
                        aria-label="Page number"
                        inputMode="numeric"
                        value={pageNumInput ?? pageNum}
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => setPageNumInput(e.target.value)}
                        onBlur={goToTypedPage}
                        onKeyDown={(e) => e.key === "Enter" && goToTypedPage()}
                    />
                    <span data-testid="preview-pdf-pages">/ {document.numPages}</span>
                </div>
                <div className="flex items-center">
                    <IonButton
                        fill="clear"
                        size="small"
                        aria-label="Zoom out"
                        onClick={() => viewerRef.current?.decreaseScale()}
                    >
                        <IonIcon slot="icon-only" icon={remove} />
                    </IonButton>
                    <IonButton
                        fill="clear"
                        size="small"
                        aria-label="Zoom in"
                        onClick={() => viewerRef.current?.increaseScale()}
                    >
                        <IonIcon slot="icon-only" icon={add} />
                    </IonButton>
                    <IonButton
                        fill="clear"
                        size="small"
                        aria-label="Fit width"
                        onClick={() => {
                            if (viewerRef.current) {
                                viewerRef.current.currentScaleValue = "page-width";
                            }
                        }}
                    >
                        <IonIcon slot="icon-only" icon={swapHorizontalOutline} />
                    </IonButton>
                </div>
            </div>
            <div className="relative grow">
                {/* pdf.js requires the scrolling container to be absolutely positioned */}
                <div
                    ref={containerRef}
                    data-testid="preview-pdf"
                    className="absolute inset-0 touch-pan-x touch-pan-y overflow-auto bg-neutral-500/30 select-text"
                >
                    <div className="pdfViewer" />
                </div>
            </div>
        </div>
    );
};

export default PDFDocumentView;
