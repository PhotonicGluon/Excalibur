import React, { useEffect, useRef, useState } from "react";

import { IonSpinner } from "@ionic/react";

import { DownloadCancelledError, downloadAndDecrypt } from "@lib/files/download";
import { File } from "@lib/files/structures";
import {
    EncryptedRangeReader,
    STREAMING_UNAVAILABLE_MESSAGES,
    StreamingUnsupported,
    StreamingUnsupportedReason,
} from "@lib/preview/stream/range-reader";
import { StreamHandle, startStream } from "@lib/preview/stream/transport";
import { bytesToHumanReadable } from "@lib/util";
import { getMIMEType } from "@lib/util/mime";

import { useStableAuth } from "@components/auth/context";
import { useSettings } from "@components/settings/context";

import { PreviewError, PreviewLoadButton, PreviewLoading, PreviewUnavailable } from "./states-components";

/** The kinds of media that can be previewed */
export type MediaKind = "video" | "audio";

type MediaState =
    | { status: "unsupported-format" } // The device cannot play this format
    | { status: "opening" }
    | { status: "streaming"; kind: StreamHandle["kind"]; url: string }
    | { status: "fallback"; reason: StreamingUnsupportedReason } // Waiting for the user to load the whole file
    | { status: "loading"; progress: number | null }
    | { status: "full"; url: string } // Playing the whole, loaded file
    | { status: "error"; message: string }
    | { status: "interrupted" }
    | { status: "unplayable" }; // Loaded, but the player could not play it

interface ContainerProps {
    /** The file to preview */
    file: File;
    /** What the file holds */
    kind: MediaKind;
    /** Called with the complete file (once loaded) */
    onLoaded: (blob: Blob) => void;
    /** Called when the user asks to download the file */
    onDownload: () => void;
    /** Whether to loop playback */
    loop: boolean;
}

function getPlayableMIMEType(filename: string, kind: MediaKind): string | null {
    const rawMIME = getMIMEType(filename);
    if (!rawMIME) {
        return null;
    }

    const canPlay = document.createElement(kind).canPlayType(rawMIME);
    return canPlay ? rawMIME : null;
}

/**
 * Controls a streaming player page.
 *
 * @param iframe the iframe showing the player page, if any
 * @param control control signals to send to the player
 */
function sendToPlayer(iframe: HTMLIFrameElement | null, control: { loop?: boolean; seek?: number }) {
    iframe?.contentWindow?.postMessage({ type: "stream-player-control", ...control }, window.location.origin);
}

const PlayerSpinner: React.FC = () => (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <IonSpinner name="crescent" color="light" />
    </div>
);

interface MediaElementProps {
    kind: MediaKind;
    src: string;
    loop: boolean;
    onReady?: (media: HTMLMediaElement) => void;
    onTimeUpdate?: (currentTime: number) => void;
    onError: () => void;
}

const MediaElement: React.FC<MediaElementProps> = ({ kind, src, loop, onReady, onTimeUpdate, onError }) => {
    const props = {
        "data-testid": `preview-${kind}`,
        src,
        controls: true,
        loop,
        preload: "metadata",
        controlsList: "nodownload",
        onLoadedMetadata: (e: React.SyntheticEvent<HTMLMediaElement>) => onReady?.(e.currentTarget),
        onTimeUpdate: (e: React.SyntheticEvent<HTMLMediaElement>) => onTimeUpdate?.(e.currentTarget.currentTime),
        onError,
    };

    if (kind === "audio") {
        return (
            <div className="flex h-full w-full items-center justify-center bg-black p-4">
                <audio {...props} className="w-full max-w-xl" />
            </div>
        );
    }
    return <video {...props} className="h-full w-full bg-black object-contain" playsInline autoPlay />;
};

const MediaPreview: React.FC<ContainerProps> = ({ file, kind, onLoaded, onDownload, loop }) => {
    // Contexts
    const auth = useStableAuth();
    const settings = useSettings();

    // States
    const [fullLoadLimit] = useState(() =>
        kind === "audio" ? settings.previewAudioFullLoadLimit : settings.previewVideoFullLoadLimit,
    );

    const [mime] = useState(() => getPlayableMIMEType(file.name, kind));

    const [state, setState] = useState<MediaState>(mime ? { status: "opening" } : { status: "unsupported-format" });
    const [mode, setMode] = useState<"stream" | "full">("stream");

    const [attempt, setAttempt] = useState(0);
    const [playerReady, setPlayerReady] = useState(false);

    // References
    const iframeRef = useRef<HTMLIFrameElement>(null);
    const loopRef = useRef(loop); // To obtain the latest value of the `loop` prop
    const positionRef = useRef(0); // Where streaming playback got to (in seconds) for use during retry attempts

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
                if (handle.kind === "player" && (kind === "audio" || loopRef.current)) {
                    // Tell the player page what to show, and how
                    const playerURL = new URL(url, window.location.href);
                    if (kind === "audio") {
                        playerURL.searchParams.set("kind", kind);
                    }
                    if (loopRef.current) {
                        playerURL.searchParams.set("loop", "1");
                    }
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
    }, [auth, file.id, file.name, file.size, fullLoadLimit, kind, mime, mode, attempt]);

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

        // `onLoaded` is deliberately left out; a new callback should not reload the file
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [auth, file.id, mime, mode, attempt]);

    useEffect(() => {
        // Keep the streaming player's looping in sync (without reloading it)
        loopRef.current = loop;
        sendToPlayer(iframeRef.current, { loop });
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
                setState({ status: "interrupted" });
                return;
            }

            const currentTime = event.data.detail?.currentTime;
            if (currentTime > 0) {
                positionRef.current = currentTime;
            }

            if (event.data.event === "loadedmetadata" || event.data.event === "canplay") {
                setPlayerReady(true);
                sendToPlayer(iframeRef.current, { loop: loopRef.current });
            }
            if (event.data.event === "loadedmetadata" && positionRef.current > 0) {
                sendToPlayer(iframeRef.current, { seek: positionRef.current });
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
                    reason={`This ${kind} format isn't supported on this device.`}
                    onDownload={onDownload}
                />
            );
        case "opening":
            return <PreviewLoading />;
        case "fallback":
            return (
                <PreviewLoadButton
                    label={`Load ${kind} (${bytesToHumanReadable(file.size, settings.fileSizeUnits)})`}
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
        case "interrupted":
            return <PreviewError message={`Couldn't play ${kind}.`} onRetry={onRetry} onDownload={onDownload} />;
        case "unplayable":
            return <PreviewUnavailable reason={`Couldn't play ${kind}.`} onDownload={onDownload} />;
        case "full":
            return (
                <MediaElement
                    kind={kind}
                    src={state.url}
                    loop={loop}
                    onError={() => setState({ status: "unplayable" })}
                />
            );
    }

    if (state.kind === "media") {
        // Streamed straight to the media element (Electron's custom stream protocol)
        return (
            <div className="relative h-full w-full bg-black">
                <MediaElement
                    kind={kind}
                    src={state.url}
                    loop={loop}
                    onReady={(media) => {
                        setPlayerReady(true);
                        if (positionRef.current > 0) {
                            media.currentTime = positionRef.current;
                        }
                    }}
                    onTimeUpdate={(currentTime) => {
                        if (currentTime > 0) {
                            positionRef.current = currentTime;
                        }
                    }}
                    onError={() => setState({ status: "interrupted" })}
                />
                {!playerReady && <PlayerSpinner />}
            </div>
        );
    }

    return (
        <div className="relative h-full w-full bg-black">
            <iframe
                ref={iframeRef}
                data-testid={`preview-${kind}-player`}
                title={`${kind.charAt(0).toUpperCase() + kind.slice(1)} player for ${file.name}`}
                className="h-full w-full border-0"
                src={state.url}
                allow="fullscreen; autoplay; picture-in-picture"
                allowFullScreen
            />
            {!playerReady && <PlayerSpinner />}
        </div>
    );
};

export default MediaPreview;
