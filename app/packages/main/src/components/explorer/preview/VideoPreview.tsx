import React, { useEffect, useRef, useState } from "react";

import { IonSpinner } from "@ionic/react";

import { DownloadCancelledError, downloadAndDecrypt } from "@lib/files/download";
import { File } from "@lib/files/structures";
import {
    EncryptedRangeReader,
    StreamingUnsupported,
    StreamingUnsupportedReason,
} from "@lib/preview/stream/range-reader";
import { StreamHandle, startStream } from "@lib/preview/stream/transport";
import { bytesToHumanReadable } from "@lib/util";
import { getMIMEType } from "@lib/util/mime";

import { useAuth } from "@components/auth/context";
import { useSettings } from "@components/settings/context";

import { PreviewError, PreviewLoadButton, PreviewLoading, PreviewUnavailable } from "./states-components";

/** Why streaming is unavailable, as shown to the user */
const STREAMING_UNAVAILABLE_MESSAGES: Record<StreamingUnsupportedReason, string> = {
    "exef-v3": "Streaming unavailable: this file uses the legacy ExEF v3 format, which doesn't support streaming.",
    "no-range": "Streaming unavailable: the server didn't accept partial (Range) requests.",
    "no-transport": "Streaming unavailable: this platform doesn't support streaming (Service Worker unavailable).",
    "size-mismatch": "Streaming unavailable: the file's encrypted header doesn't match its listed size.",
};

type VideoState =
    | { status: "unsupported-format" } // The device cannot play this format
    | { status: "opening" }
    | { status: "streaming"; kind: StreamHandle["kind"]; url: string }
    | { status: "fallback"; reason: StreamingUnsupportedReason } // Waiting for the user to load the whole file
    | { status: "loading"; progress: number | null }
    | { status: "full"; url: string } // Playing the whole, loaded file
    | { status: "error"; message: string }
    | { status: "unplayable" }; // Loaded, but the player could not play it

interface ContainerProps {
    /** The video to preview */
    file: File;
    /** Called with the complete video (once loaded) */
    onLoaded: (blob: Blob) => void;
    /** Called when the user asks to download the video */
    onDownload: () => void;
    /** Whether to loop the video */
    loop: boolean;
}

function getVideoMIMEType(filename: string): string | null {
    const rawMIME = getMIMEType(filename);
    if (!rawMIME) {
        return null;
    }

    const canPlay = document.createElement("video").canPlayType(rawMIME);
    return canPlay ? rawMIME : null;
}

/**
 * Tells a streaming player page whether to loop.
 *
 * @param iframe the iframe showing the player page, if any
 * @param loop whether to loop
 */
function sendLoopToPlayer(iframe: HTMLIFrameElement | null, loop: boolean) {
    iframe?.contentWindow?.postMessage({ type: "stream-player-control", loop }, window.location.origin);
}

const PlayerSpinner: React.FC = () => (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <IonSpinner name="crescent" color="light" />
    </div>
);

const VideoElement: React.FC<{ src: string; loop: boolean; onReady?: () => void; onError: () => void }> = (props) => (
    <video
        data-testid="preview-video"
        className="h-full w-full bg-black object-contain"
        src={props.src}
        controls
        playsInline
        autoPlay
        loop={props.loop}
        preload="metadata"
        controlsList="nodownload"
        onLoadedMetadata={props.onReady}
        onError={props.onError}
    />
);

const VideoPreview: React.FC<ContainerProps> = ({ file, onLoaded, onDownload, loop }) => {
    // Contexts
    const auth = useAuth();
    const settings = useSettings();

    // States
    const [fullLoadLimit] = useState(settings.previewVideoFullLoadLimit);

    const [mime] = useState(() => getVideoMIMEType(file.name));

    const [state, setState] = useState<VideoState>(mime ? { status: "opening" } : { status: "unsupported-format" });
    const [mode, setMode] = useState<"stream" | "full">("stream");

    const [attempt, setAttempt] = useState(0);
    const [playerReady, setPlayerReady] = useState(false);

    // References
    const iframeRef = useRef<HTMLIFrameElement>(null);
    const loopRef = useRef(loop); // To obtain the latest value of the `loop` prop

    // Effects
    useEffect(() => {
        // Streaming
        if (!mime || mode !== "stream") {
            return;
        }

        const controller = new AbortController();
        let handle: StreamHandle | null = null;

        // Start an asynchronous function that begins the stream
        /* async */ (async () => {
            try {
                const reader = await EncryptedRangeReader.open(auth, file.id, file.size, controller.signal);
                handle = await startStream(reader, mime);
                if (controller.signal.aborted) {
                    handle.close();
                    return;
                }

                let url = handle.url;
                if (handle.kind === "player" && loopRef.current) {
                    // Include the loop parameter in the URL
                    const playerURL = new URL(url, window.location.href);
                    playerURL.searchParams.set("loop", "1");
                    url = playerURL.pathname + playerURL.search;
                }
                setState({ status: "streaming", kind: handle.kind, url });
            } catch (e) {
                if (controller.signal.aborted || e instanceof DownloadCancelledError) {
                    return;
                }

                if (e instanceof StreamingUnsupported) {
                    console.debug(`Cannot stream '${file.name}': ${e.reason} (${e.message})`);
                    if (fullLoadLimit > 0 && file.size <= fullLoadLimit) {
                        setState({ status: "loading", progress: null });
                        setMode("full");
                    } else {
                        setState({ status: "fallback", reason: e.reason });
                    }
                    return;
                }

                console.error(e);
                setState({ status: "error", message: (e as Error).message });
            }
        })();

        return () => {
            controller.abort();
            handle?.close();
        };
    }, [auth, file.id, file.name, file.size, fullLoadLimit, mime, mode, attempt]);

    useEffect(() => {
        // Loading the whole file
        if (mode !== "full") {
            return;
        }

        const controller = new AbortController();
        let url: string | null = null;
        downloadAndDecrypt(auth, file.id, controller.signal, {
            onProgress: (progress) => setState({ status: "loading", progress }),
        })
            .then((blob) => {
                if (controller.signal.aborted) return;
                onLoaded(blob);
                url = URL.createObjectURL(new Blob([blob], { type: mime ?? "" }));
                setState({ status: "full", url });
            })
            .catch((e: Error) => {
                if (e instanceof DownloadCancelledError || controller.signal.aborted) return;
                console.error(e);
                setState({ status: "error", message: e.message });
            });

        return () => {
            controller.abort();
            if (url) {
                URL.revokeObjectURL(url);
            }
        };

        // `onLoaded` is deliberately left out; a new callback should not reload the video
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [auth, file.id, mime, mode, attempt]);

    useEffect(() => {
        // Keep the streaming player's looping in sync (without reloading it)
        loopRef.current = loop;
        sendLoopToPlayer(iframeRef.current, loop);
    }, [loop]);

    useEffect(() => {
        // Events from the streaming player
        function onMessage(event: MessageEvent) {
            if (event.origin !== window.location.origin) {
                return;
            }
            if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) {
                return;
            }
            if (event.data?.type !== "stream-player") {
                return;
            }

            if (event.data.event === "error") {
                console.error("Streaming player error", event.data.detail);
                setState({ status: "unplayable" });
            } else if (event.data.event === "loadedmetadata" || event.data.event === "canplay") {
                setPlayerReady(true);
                sendLoopToPlayer(iframeRef.current, loopRef.current);
            }
        }

        window.addEventListener("message", onMessage);
        return () => window.removeEventListener("message", onMessage);
    }, []);

    // Functions
    function onRetry() {
        setState(mode === "stream" ? { status: "opening" } : { status: "loading", progress: null });
        setPlayerReady(false);
        setAttempt((n) => n + 1);
    }

    // Rendering
    switch (state.status) {
        case "unsupported-format":
            return (
                <PreviewUnavailable
                    reason="This video format isn't supported on this device."
                    onDownload={onDownload}
                />
            );
        case "opening":
            return <PreviewLoading />;
        case "fallback":
            return (
                <PreviewLoadButton
                    label={`Load video (${bytesToHumanReadable(file.size, settings.fileSizeUnits)})`}
                    note={STREAMING_UNAVAILABLE_MESSAGES[state.reason]}
                    onLoad={() => {
                        setState({ status: "loading", progress: null });
                        setMode("full");
                    }}
                />
            );
        case "loading":
            return <PreviewLoading progress={state.progress} />;
        case "error":
            return <PreviewError message={state.message} onRetry={onRetry} />;
        case "unplayable":
            return <PreviewUnavailable reason="Couldn't play video." onDownload={onDownload} />;
        case "full":
            return <VideoElement src={state.url} loop={loop} onError={() => setState({ status: "unplayable" })} />;
    }

    if (state.kind === "media") {
        // Streamed straight to the <video> element (Electron's custom stream protocol)
        return (
            <div className="relative h-full w-full bg-black">
                <VideoElement
                    src={state.url}
                    loop={loop}
                    onReady={() => setPlayerReady(true)}
                    onError={() => setState({ status: "unplayable" })}
                />
                {!playerReady && <PlayerSpinner />}
            </div>
        );
    }

    return (
        <div className="relative h-full w-full bg-black">
            <iframe
                ref={iframeRef}
                data-testid="preview-video-player"
                title={`Video player for ${file.name}`}
                className="h-full w-full border-0"
                src={state.url}
                allow="fullscreen; autoplay; picture-in-picture"
                allowFullScreen
            />
            {!playerReady && <PlayerSpinner />}
        </div>
    );
};

export default VideoPreview;
