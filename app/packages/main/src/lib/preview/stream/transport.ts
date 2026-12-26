import { getStreamBridge, startElectronStream } from "./electron-transport";
import { EncryptedRangeReader, StreamingUnsupported } from "./range-reader";
import { closeSession, handleRangeRequest, hasSession, openSession } from "./sessions";

/** Path of the streaming Service Worker script wrt `public` */
const SW_URL = "/stream-sw.js";
/**
 * Scope of the streaming Service Worker.
 *
 * The worker will not see any requests outside this scope.
 */
const SW_SCOPE = "/__stream/";
/** How long to wait for the worker to acknowledge a new stream */
const REGISTER_TIMEOUT = 5;

/** How streams reach the player on this platform, or `null` if they cannot */
export type StreamTransport = "electron" | "service-worker" | null;

/**
 * A stream being served to a player.
 */
export interface StreamHandle {
    /**
     * What `url` points to. Either:
     * - a player page to show in an iframe (`player`); or
     * - the media itself to play in a `<video>` element (`media`)
     */
    kind: "player" | "media";
    /** Where to play the stream from */
    url: string;
    /** Stops serving the stream */
    close: () => void;
}

/**
 * Determines how streams can reach the player on this platform.
 *
 * @returns the transport, or `null` if streaming is not possible
 */
export function detectTransport(): StreamTransport {
    if (getStreamBridge()) {
        // Use the custom stream protocol
        return "electron";
    }

    if (
        typeof navigator !== "undefined" &&
        "serviceWorker" in navigator &&
        window.isSecureContext &&
        window.location.protocol.startsWith("http")
    ) {
        return "service-worker";
    }
    return null;
}

let workerPromise: Promise<ServiceWorker> | null = null;

/**
 * Registers the streaming Service Worker once, and starts answering its requests.
 *
 * @returns a promise which resolves to the active worker
 */
function getWorker(): Promise<ServiceWorker> {
    if (!workerPromise) {
        workerPromise = (async () => {
            navigator.serviceWorker.addEventListener("message", onWorkerMessage);
            navigator.serviceWorker.startMessages();

            const registration = await navigator.serviceWorker.register(SW_URL, { scope: SW_SCOPE });
            return registration.active ?? (await waitForActivation(registration));
        })();
        workerPromise.catch(() => {
            workerPromise = null; // Allow retrying later
        });
    }
    return workerPromise;
}

/**
 * Waits for a registration's worker to activate.
 *
 * @param registration the registration
 * @returns a promise which resolves to the active worker
 */
function waitForActivation(registration: ServiceWorkerRegistration): Promise<ServiceWorker> {
    return new Promise((resolve, reject) => {
        const worker = registration.installing ?? registration.waiting;
        if (!worker) {
            if (registration.active) resolve(registration.active);
            else reject(new Error("Service Worker did not install"));
            return;
        }

        worker.addEventListener("statechange", () => {
            if (worker.state === "activated") resolve(worker);
            if (worker.state === "redundant") reject(new Error("Service Worker became redundant"));
        });
    });
}

/**
 * Tells the worker that this window owns a stream.
 *
 * @param worker the worker
 * @param token the stream's token
 */
function registerToken(worker: ServiceWorker, token: string): Promise<void> {
    return new Promise((resolve, reject) => {
        if (worker.state === "redundant") {
            // No point waiting for a redundant worker; reject now
            reject(new Error("Service Worker is redundant"));
            return;
        }

        const channel = new MessageChannel();
        const timer = setTimeout(() => reject(new Error("Service Worker did not respond")), REGISTER_TIMEOUT * 1000);
        channel.port1.onmessage = () => {
            clearTimeout(timer);
            resolve();
        };
        worker.postMessage({ type: "register", token }, [channel.port2]);
    });
}

/**
 * Forgets the cached worker and removes its registration, so that the next call to `getWorker()`
 * starts anew.
 */
async function discardWorker() {
    workerPromise = null;

    // `getRegistration()` matches by URL, so check that it isn't a registration with a wider scope
    const registration = await navigator.serviceWorker.getRegistration(SW_SCOPE);
    if (registration?.scope.endsWith(SW_SCOPE)) {
        await registration.unregister();
    }
}

/**
 * Registers a stream with the worker.
 *
 * This will also replace the worker if it has stopped working.
 *
 * @param token the stream's token
 * @returns a promise which resolves to the worker that accepted the stream
 */
async function connectWorker(token: string): Promise<ServiceWorker> {
    const connect = async () => {
        const worker = await getWorker();
        await registerToken(worker, token);
        return worker;
    };

    try {
        return await connect();
    } catch (e) {
        console.warn(`Restarting the streaming worker: ${(e as Error).message}`);
        await discardWorker();
        return await connect();
    }
}

/**
 * Answers messages from the streaming worker.
 *
 * @param event the message event
 */
async function onWorkerMessage(event: MessageEvent) {
    const data = event.data ?? {};
    if (typeof data.token !== "string") return;

    if (data.type === "who-owns") {
        // The worker lost track of a stream (e.g., it was restarted). Claim it if it is ours
        if (hasSession(data.token)) {
            event.source?.postMessage({ type: "register", token: data.token });
        }
        return;
    }

    if (data.type !== "range") return;
    const port = event.ports[0];
    if (!port) return;

    const reply = handleRangeRequest(data.token, data.start, data.end);
    if (!reply.ok) {
        port.postMessage(reply);
        return;
    }

    try {
        port.postMessage(reply, [reply.stream as unknown as Transferable]);
    } catch {
        // Transferable streams are unsupported, fallback to sending bytes instead
        try {
            const buffer = await new Response(reply.stream).arrayBuffer();
            port.postMessage({ ...reply, stream: undefined, buffer }, [buffer]);
        } catch (e) {
            port.postMessage({ ok: false, status: 500, error: (e as Error).message });
        }
    }
}

/**
 * Starts serving a file to a player.
 *
 * @param reader the reader for the file's plaintext
 * @param mime the MIME type to serve the file as
 * @returns a promise which resolves to the stream's handle
 * @throws {StreamingUnsupported} if streaming is not possible on this platform
 */
export async function startStream(reader: EncryptedRangeReader, mime: string): Promise<StreamHandle> {
    const transport = detectTransport();
    if (transport === null) {
        throw new StreamingUnsupported("no-transport");
    }

    const token = openSession(reader, mime);
    if (transport === "electron") {
        const { url, close } = startElectronStream(getStreamBridge()!, token);
        return {
            kind: "media",
            url,
            close: () => {
                closeSession(token);
                close();
            },
        };
    }

    let worker: ServiceWorker;
    try {
        worker = await connectWorker(token);
    } catch (e) {
        closeSession(token);
        console.error(e);
        throw new StreamingUnsupported("no-transport", `Could not start the streaming worker: ${(e as Error).message}`);
    }

    return {
        kind: "player",
        url: `${SW_SCOPE}player?token=${token}`,
        close: () => {
            closeSession(token);
            worker.postMessage({ type: "unregister", token });
        },
    };
}
