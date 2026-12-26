import type { PDFDocumentLoadingTask, PDFDocumentProxy } from "pdfjs-dist";
import React, { useEffect, useState } from "react";

import { DownloadCancelledError, downloadAndDecrypt } from "@lib/files/download";
import { File } from "@lib/files/structures";
import { PDFJSModules, getPDFAssetOptions, loadPDFJS } from "@lib/preview/pdf/pdfjs";
import { PDF_RANGE_CHUNK_SIZE, createRangeTransport } from "@lib/preview/pdf/range-transport";
import {
    EncryptedRangeReader,
    STREAMING_UNAVAILABLE_MESSAGES,
    StreamingUnsupported,
    StreamingUnsupportedReason,
} from "@lib/preview/stream/range-reader";
import { bytesToHumanReadable } from "@lib/util";

import { useStableAuth } from "@components/auth/context";
import { useSettings } from "@components/settings/context";

import PDFDocumentView from "./PDFDocumentView";
import { PreviewError, PreviewLoadButton, PreviewLoading, PreviewUnavailable } from "./states-components";

type PDFState =
    | { status: "loading"; progress: number | null }
    | { status: "fallback"; reason: StreamingUnsupportedReason } // Waiting for the user to load the whole file
    | { status: "unavailable"; reason: string }
    | { status: "error"; message: string }
    | { status: "done"; modules: PDFJSModules; document: PDFDocumentProxy };

interface ContainerProps {
    /** The PDF to preview */
    file: File;
    /** Called with the complete file (once loaded) */
    onLoaded: (blob: Blob) => void;
    /** Called when the user asks to download the file */
    onDownload: () => void;
}

const PDFPreview: React.FC<ContainerProps> = ({ file, onLoaded, onDownload }) => {
    // Contexts
    const auth = useStableAuth();
    const settings = useSettings();

    // States
    const [fullLoadLimit] = useState(() => settings.previewPDFFullLoadLimit);
    const [state, setState] = useState<PDFState>({ status: "loading", progress: null });

    const [mode, setMode] = useState<"range" | "full">("range");
    const [attempt, setAttempt] = useState(0);

    // Effects
    useEffect(() => {
        // Load the PDF into the document view
        const controller = new AbortController();
        let task: PDFDocumentLoadingTask | null = null;
        let releaseWorker = () => {};

        /** Stops any loading, and frees the document and its worker */
        function release() {
            controller.abort();
            const destroyed = task?.destroy() ?? Promise.resolve();
            /* async */ destroyed.finally(releaseWorker);
        }

        /* async */ (async () => {
            // Load the pdf.js modules lazily
            let modules: PDFJSModules;
            try {
                modules = await loadPDFJS();
            } catch (e) {
                console.error(e);
                setState({ status: "unavailable", reason: "This browser or WebView may be too old to show PDFs." });
                return;
            }

            // Decide where the data comes from
            let reader: EncryptedRangeReader | null = null;
            let data: Uint8Array | null = null;
            if (mode === "range") {
                // Get the range of data to load
                try {
                    reader = await EncryptedRangeReader.open(auth, file.id, file.size, controller.signal);
                } catch (e) {
                    if (!(e instanceof StreamingUnsupported)) {
                        throw e;
                    }

                    console.debug(`Cannot partially load '${file.name}': ${e.reason} (${e.message})`);
                    if (controller.signal.aborted) {
                        return;
                    }

                    if (fullLoadLimit > 0 && file.size <= fullLoadLimit) {
                        setMode("full");
                    } else {
                        setState({ status: "fallback", reason: e.reason });
                    }
                    return;
                }
            } else {
                // Download the entire file
                const blob = await downloadAndDecrypt(auth, file.id, controller.signal, {
                    onProgress: (progress) => setState({ status: "loading", progress }),
                });
                if (controller.signal.aborted) {
                    return;
                }
                onLoaded(blob);
                data = new Uint8Array(await blob.arrayBuffer());
            }

            if (controller.signal.aborted) {
                return;
            }

            // Open the document
            const { pdfjs, createWorker } = modules;
            const { worker, port } = createWorker();
            releaseWorker = () => {
                worker.destroy();
                port.terminate();
            };

            const source = reader
                ? {
                      range: createRangeTransport(pdfjs, reader, (e) => {
                          console.error(e);
                          release();
                          setState({ status: "error", message: e.message });
                      }),
                      rangeChunkSize: PDF_RANGE_CHUNK_SIZE,
                      disableAutoFetch: true,
                      disableStream: true,
                  }
                : { data: data! };
            task = pdfjs.getDocument({ ...source, worker, enableXfa: false, ...getPDFAssetOptions() });

            const document = await task.promise;
            if (controller.signal.aborted) {
                return;
            }
            setState({ status: "done", modules, document });
        })().catch((e: Error) => {
            if (e instanceof DownloadCancelledError || controller.signal.aborted) {
                // Ignore errors from cancelled downloads
                return;
            }
            console.error(e);

            if (e.name === "PasswordException") {
                setState({ status: "unavailable", reason: "This PDF is password-protected." });
            } else if (e.name === "InvalidPDFException") {
                setState({ status: "unavailable", reason: "This PDF couldn't be displayed." });
            } else {
                setState({ status: "error", message: e.message });
            }
        });

        return release;

        // `onLoaded` is deliberately left out; a new callback should not reload the file
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [auth, file.id, file.name, file.size, fullLoadLimit, mode, attempt]);

    // Rendering
    switch (state.status) {
        case "loading":
            return <PreviewLoading progress={state.progress} />;
        case "fallback":
            return (
                <PreviewLoadButton
                    label={`Load preview (${bytesToHumanReadable(file.size, settings.fileSizeUnits)})`}
                    note={STREAMING_UNAVAILABLE_MESSAGES[state.reason]}
                    onLoad={() => {
                        setState({ status: "loading", progress: null });
                        setMode("full");
                    }}
                />
            );
        case "unavailable":
            return <PreviewUnavailable reason={state.reason} onDownload={onDownload} />;
        case "error":
            return (
                <PreviewError
                    message={state.message}
                    onRetry={() => {
                        setState({ status: "loading", progress: null });
                        setAttempt((n) => n + 1);
                    }}
                />
            );
    }

    return <PDFDocumentView modules={state.modules} document={state.document} />;
};

export default PDFPreview;
