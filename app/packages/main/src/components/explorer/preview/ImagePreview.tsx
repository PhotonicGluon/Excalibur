import React, { useEffect, useState } from "react";

import { DownloadCancelledError, downloadAndDecrypt } from "@lib/files/download";
import { File } from "@lib/files/structures";
import { bytesToHumanReadable } from "@lib/util";
import { getMIMEType } from "@lib/util/mime";

import { useStableAuth } from "@components/auth/context";
import { useSettings } from "@components/settings/context";

import { PreviewError, PreviewLoadButton, PreviewLoading, PreviewUnavailable } from "./states-components";

type ImageState =
    | { status: "waiting" }
    | { status: "loading"; progress: number | null }
    | { status: "error"; message: string }
    | { status: "broken" } // Loaded, but the browser could not display it
    | { status: "done"; url: string };

interface ContainerProps {
    /** The image to preview */
    file: File;
    /** Called with the complete image (once loaded) */
    onLoaded: (blob: Blob) => void;
    /** Called when the user asks to download the image */
    onDownload: () => void;
}

/**
 * Encodes a blob as a `data:` URL.
 *
 * @param blob the blob to encode
 * @returns a promise which resolves to the URL
 */
function toDataURL(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
    });
}

const ImagePreview: React.FC<ContainerProps> = ({ file, onLoaded, onDownload }) => {
    // Contexts
    const auth = useStableAuth();
    const settings = useSettings();

    // States
    const [autoLoad] = useState(
        () => settings.previewImageAutoLoadLimit > 0 && file.size <= settings.previewImageAutoLoadLimit,
    );
    const [state, setState] = useState<ImageState>(
        autoLoad ? { status: "loading", progress: null } : { status: "waiting" },
    );
    const [actualSize, setActualSize] = useState(false);
    const [attempt, setAttempt] = useState(0);

    // Effects
    const shouldLoad = state.status !== "waiting";
    useEffect(() => {
        if (!shouldLoad) return;

        const controller = new AbortController();
        let url: string | null = null;

        downloadAndDecrypt(auth, file.id, controller.signal, {
            onProgress: (progress) => setState({ status: "loading", progress }),
        })
            .then(async (blob) => {
                if (controller.signal.aborted) {
                    return;
                }
                onLoaded(blob);

                // The type matters for some formats (notably SVG)
                const typed = new Blob([blob], { type: getMIMEType(file.name) ?? "" });
                if (typed.type === "image/svg+xml") {
                    // SVGs can hold scripts which could run in the app's origin.
                    // So convert all SVG blobs to use "data:" urls
                    const dataURL = await toDataURL(typed);
                    if (controller.signal.aborted) {
                        return;
                    }
                    setState({ status: "done", url: dataURL });
                    return;
                }

                url = URL.createObjectURL(typed);
                setState({ status: "done", url });
            })
            .catch((e: Error) => {
                if (e instanceof DownloadCancelledError || controller.signal.aborted) return;
                console.error(e);
                setState({ status: "error", message: e.message });
            });

        return () => {
            controller.abort();
            if (url) URL.revokeObjectURL(url);
        };

        // `onLoaded` is deliberately left out; a new callback should not reload the image
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [auth, file.id, file.name, shouldLoad, attempt]);

    // Render
    switch (state.status) {
        case "waiting":
            return (
                <PreviewLoadButton
                    label={`Load preview (${bytesToHumanReadable(file.size, settings.fileSizeUnits)})`}
                    note="This image is large, so it isn't loaded automatically."
                    onLoad={() => setState({ status: "loading", progress: null })}
                />
            );
        case "loading":
            return <PreviewLoading progress={state.progress} />;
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
        case "broken":
            return <PreviewUnavailable reason="This image couldn't be displayed." onDownload={onDownload} />;
    }

    const checkerboardPattern = "bg-[repeating-conic-gradient(#8882_0_25%,transparent_0_50%)] bg-size-[2rem_2rem]";
    return (
        <div
            className={
                "h-full w-full " +
                checkerboardPattern +
                " " +
                (actualSize ? "overflow-auto" : "flex items-center justify-center overflow-hidden")
            }
        >
            <img
                data-testid="preview-image"
                src={state.url}
                alt={file.name}
                title={actualSize ? "Click to fit to screen" : "Click to view at actual size"}
                className={
                    actualSize ? "max-w-none cursor-zoom-out" : "max-h-full max-w-full cursor-zoom-in object-contain"
                }
                onClick={() => setActualSize(!actualSize)}
                onError={() => setState({ status: "broken" })}
            />
        </div>
    );
};

export default ImagePreview;
