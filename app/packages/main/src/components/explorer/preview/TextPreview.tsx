import React, { useEffect, useState } from "react";

import { IonLabel, IonNote, IonToggle } from "@ionic/react";

import { DownloadCancelledError, downloadAndDecryptHead } from "@lib/files/download";
import { File } from "@lib/files/structures";
import { decodeTextPreview } from "@lib/preview/load";
import { bytesToHumanReadable } from "@lib/util";

import { useStableAuth } from "@components/auth/context";
import { useSettings } from "@components/settings/context";

import { PreviewError, PreviewLoading, PreviewUnavailable } from "./states-components";

type TextState =
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "binary" }
    | { status: "legacy" }
    | { status: "done"; text: string; complete: boolean };

interface ContainerProps {
    /** The file to preview */
    file: File;
    /** Called when the user asks to download the file */
    onDownload: () => void;
}

const TextPreview: React.FC<ContainerProps> = ({ file, onDownload }) => {
    // Contexts
    const auth = useStableAuth();
    const settings = useSettings();

    // States
    const [state, setState] = useState<TextState>({ status: "loading" });
    const [wrap, setWrap] = useState(true);
    const [attempt, setAttempt] = useState(0);

    const [snippetSize] = useState(settings.previewTextSnippetSize);

    // Effects
    useEffect(() => {
        const controller = new AbortController();

        downloadAndDecryptHead(auth, file.id, snippetSize, controller.signal)
            .then((head) => {
                if (head.legacyTooLarge) {
                    // ExEF v3 and too large
                    setState({ status: "legacy" });
                    return;
                }

                // Try and decode the head of data
                const text = decodeTextPreview(head.data, !head.complete);
                setState(text === null ? { status: "binary" } : { status: "done", text, complete: head.complete });
            })
            .catch((e: Error) => {
                if (e instanceof DownloadCancelledError || controller.signal.aborted) return;
                console.error(e);
                setState({ status: "error", message: e.message });
            });

        return () => controller.abort();
    }, [auth, file.id, snippetSize, attempt]);

    // Render
    switch (state.status) {
        case "loading":
            return <PreviewLoading />;
        case "error":
            return (
                <PreviewError
                    message={state.message}
                    onRetry={() => {
                        setState({ status: "loading" });
                        setAttempt((n) => n + 1);
                    }}
                />
            );
        case "binary":
            return <PreviewUnavailable reason="This file contains binary content." onDownload={onDownload} />;
        case "legacy":
            return (
                <PreviewUnavailable
                    reason="This file uses the legacy ExEF v3 format, which can only be previewed when it is small."
                    onDownload={onDownload}
                />
            );
    }

    return (
        <div className="flex h-full flex-col">
            <div className="my-2 flex items-center justify-end gap-2 px-2">
                <IonLabel>Wrap</IonLabel>
                <IonToggle
                    checked={wrap}
                    onIonChange={(e) => {
                        const newWrap = e.detail.checked;
                        setWrap(newWrap);
                    }}
                ></IonToggle>
            </div>
            {state.text.length !== 0 ? (
                <pre
                    data-testid="preview-text"
                    className={
                        "m-0 grow overflow-auto p-4 font-mono text-sm select-text " +
                        (wrap ? "wrap-break-word whitespace-pre-wrap" : "whitespace-pre")
                    }
                >
                    {state.text}
                </pre>
            ) : (
                <IonNote className="block p-2 text-center text-sm" data-testid="preview-empty">
                    This file is empty.
                </IonNote>
            )}
            {!state.complete && (
                <IonNote className="block p-2 text-center text-sm" data-testid="preview-truncated">
                    Showing the first {bytesToHumanReadable(snippetSize, settings.fileSizeUnits)} of{" "}
                    {bytesToHumanReadable(file.size, settings.fileSizeUnits)}. Download the file to see all of it.
                </IonNote>
            )}
        </div>
    );
};

export default TextPreview;
