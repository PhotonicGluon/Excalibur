import { handleRangeRequest } from "./sessions";

export const STREAM_SCHEME = "excalibur-stream"; // Must match `packages/electron/stream-protocol.ts`

/**
 * The bridge to the custom stream protocol that is exposed by the Electron preload script.
 *
 * See `packages/electron/stream-protocol.ts` for the protocol itself.
 */
export interface ExcaliburStreamBridge {
    register: (token: string) => void;
    unregister: (token: string) => void;
    onOpen: (callback: (id: number, token: string, start: number, end: number) => void) => void;
    onPull: (callback: (id: number) => void) => void;
    onCancel: (callback: (id: number) => void) => void;
    sendHead: (id: number, head: unknown) => void;
    sendData: (id: number, chunk: Uint8Array | null) => void;
    sendError: (id: number, message: string) => void;
}

/**
 * @returns the stream bridge, if running in Electron
 */
export function getStreamBridge(): ExcaliburStreamBridge | null {
    if (typeof window === "undefined") return null;
    return (window as { excaliburStream?: ExcaliburStreamBridge }).excaliburStream ?? null;
}

/** Readers of the replies being sent, by request ID */
const replies = new Map<number, ReadableStreamDefaultReader<Uint8Array>>();
let installedOn: ExcaliburStreamBridge | null = null;

/**
 * Starts answering the main process's requests on a bridge.
 *
 * Run only once per bridge.
 *
 * @param bridge the bridge
 */
function install(bridge: ExcaliburStreamBridge) {
    if (installedOn === bridge) {
        return;
    }
    installedOn = bridge;

    bridge.onOpen((id, token, start, end) => {
        const reply = handleRangeRequest(token, start, end);
        if (!reply.ok) {
            bridge.sendHead(id, reply);
            return;
        }
        const { stream, ...head } = reply;
        replies.set(id, stream.getReader());
        bridge.sendHead(id, head);
    });

    bridge.onPull(async (id) => {
        const reader = replies.get(id);
        if (!reader) {
            bridge.sendError(id, "Unknown request");
            return;
        }
        try {
            const { done, value } = await reader.read();
            if (done) {
                replies.delete(id);
                bridge.sendData(id, null);
            } else {
                bridge.sendData(id, value);
            }
        } catch (e) {
            replies.delete(id);
            bridge.sendError(id, (e as Error).message);
        }
    });

    bridge.onCancel((id) => {
        const reader = replies.get(id);
        replies.delete(id);
        reader?.cancel().catch(() => {});
    });
}

/**
 * Serves a stream session through the custom stream protocol.
 *
 * @param bridge the bridge
 * @param token the session's token
 * @returns the URL to play the stream from, and a function that stops serving it
 */
export function startElectronStream(bridge: ExcaliburStreamBridge, token: string): { url: string; close: () => void } {
    install(bridge);
    bridge.register(token);
    return {
        url: `${STREAM_SCHEME}://media/${token}`,
        close: () => bridge.unregister(token),
    };
}

/**
 * Forgets the installed bridge and pending replies (for tests).
 */
export function resetElectronTransport() {
    installedOn = null;
    replies.clear();
}
