// @ts-check
/// <reference lib="webworker" />
/*
 * Service Worker for streaming decrypted media in file previews.
 *
 * It is registered with the scope `/__stream/`, so it only ever sees requests from pages under that
 * path, i.e. the player pages it generates itself; the rest of the app is untouched (no caching,
 * no offline behaviour). It serves:
 *
 * - `/__stream/player?token=<token>[&kind=audio][&loop=1][&seek=<seconds>]`: a small HTML page with
 *      a <video> or <audio> element.
 *      - Being in scope, the HTML page is controlled by this worker, so any media requests it
 *        receives come here.
 *      - It is shown in an `<iframe>` element.
 * - `/__stream/media/<token>`: byte ranges of the decrypted file, as 206 responses.
 *      - The bytes are requested from the window that registered the token`.
 *
 * Kept as plain, dependency-free JavaScript so that it can be served as-is at `/stream-sw.js` in
 * development and in every build.
 */

// Constants
/** Maximum number of bytes served for an open-ended range request */
const OPEN_ENDED_WINDOW = 8 * 1024 * 1024; // 8 MiB

/** How long to wait for the owning window to answer a range request */
const OWNER_REPLY_TIMEOUT = 30;

/** How long to wait for a window to claim an unknown token (e.g., after this worker restarted) */
const CLAIM_TIMEOUT = 2;

// Global variables
const sw = /** @type {ServiceWorkerGlobalScope} */ (/** @type {unknown} */ (self));
/** @type {Map<string, string>} Token to the client ID of the window that owns the stream */
const owners = new Map();
/**
 * Pending claims of unknown tokens, shared by all requests for the same token
 *
 * @type {Map<string, { promise: Promise<string | null>, resolve: (clientID: string | null) => void }>}
 */
const pendingClaims = new Map();

// Event listeners
sw.addEventListener("install", () => {
    sw.skipWaiting();
});

sw.addEventListener("activate", (event) => {
    event.waitUntil(sw.clients.claim());
});

sw.addEventListener("message", (event) => {
    const data = event.data ?? {};
    const source = /** @type {Client | null} */ (event.source);
    if (typeof data.token !== "string") return;

    if (data.type === "register" && source) {
        owners.set(data.token, source.id);
        pendingClaims.get(data.token)?.resolve(source.id);
        pendingClaims.delete(data.token);
        event.ports[0]?.postMessage({ ok: true });
    } else if (data.type === "unregister") {
        owners.delete(data.token);
    }
});

// Helper functions
/**
 * Parses a `Range` header.
 *
 * If the header is `null`, it means the whole file.
 *
 * @param {string | null} value the header's value
 * @returns {{ start: number, end: number | null } | null} the range (`end` is `null` when
 *      open-ended), or `null` if it is malformed or not a single range
 */
function _parseRange(value) {
    if (!value) {
        return { start: 0, end: null };
    }

    const match = /^bytes=(\d+)-(\d*)$/.exec(value.trim());
    if (!match) {
        return null;
    }

    const start = Number(match[1]);
    const end = match[2] === "" ? null : Number(match[2]);
    if (end !== null && end < start) {
        return null;
    }

    return { start, end };
}

/**
 * Escapes a string for use in an HTML attribute.
 *
 * @param {string} value the string
 * @returns {string} the escaped string
 */
function _escapeAttribute(value) {
    return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

// Main functions
/**
 * Builds the player page for a stream.
 *
 * Video autoplays as soon as it can; audio waits for the user.
 *
 * The page loops playback if `loop` is set; the parent window can change that later by posting
 * `{ type: "stream-player-control", loop }` to it. Likewise, `seek` (in seconds) moves playback.
 *
 * @param {string} token the stream's token
 * @param {boolean} loop whether to loop from the start
 * @param {boolean} audio whether the stream is audio, rather than video
 * @returns {string} the HTML
 */
function playerHTML(token, loop, audio) {
    const src = _escapeAttribute(`/__stream/media/${encodeURIComponent(token)}`);
    const tag = audio ? "audio" : "video";
    const attributes = audio ? "controls" : "controls playsinline autoplay";
    return `<!DOCTYPE html>
<html>
    <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <style>
            html,
            body {
                margin: 0;
                height: 100%;
                background: #000;
                overflow: hidden;
            }

            video {
                display: block;
                width: 100%;
                height: 100%;
                object-fit: contain;
            }

            body.audio {
                display: flex;
                align-items: center;
                justify-content: center;
            }

            audio {
                width: calc(100% - 2rem);
                max-width: 36rem;
            }
        </style>
    </head>
    <body class="${tag}">
        <${tag} ${attributes}${loop ? " loop" : ""} preload="metadata" controlslist="nodownload" src="${src}"></${tag}>
        <script>
            const media = document.querySelector("video, audio");
            const send = (event, detail) =>
                parent.postMessage({ type: "stream-player", event, detail }, location.origin);

            for (const name of ["loadedmetadata", "canplay", "playing", "timeupdate", "waiting", "seeking", "seeked", "ended"]) {
                media.addEventListener(name, () =>
                    send(name, { currentTime: media.currentTime, duration: media.duration }),
                );
            }

            // Controls from the parent window
            window.addEventListener("message", (event) => {
                if (event.origin !== location.origin || event.source !== parent) {
                    return;
                }

                const data = event.data || {};
                if (data.type !== "stream-player-control") {
                    return;
                }
                if (typeof data.loop === "boolean") {
                    media.loop = data.loop;
                }
                if (typeof data.seek === "number") {
                    media.currentTime = data.seek;
                }
            });

            media.addEventListener("error", () =>
                send("error", { code: media.error && media.error.code, message: media.error && media.error.message }),
            );
        </script>
    </body>
</html>`;
}

/**
 * Finds the window that owns a token.
 *
 * If the token is unknown (which could be caused by, for example, the worker being restarted,
 * thereby losing its state), asks all windows to claim it again.
 *
 * @param {string} token the stream's token
 * @returns {Promise<Client | null>} the owning window, if any
 */
async function findOwner(token) {
    const knownID = owners.get(token);
    if (knownID) {
        const client = await sw.clients.get(knownID);
        if (client) return client;
        owners.delete(token);
    }

    const clientID = await claimOwner(token);
    return clientID ? ((await sw.clients.get(clientID)) ?? null) : null;
}

/**
 * Asks all windows to claim an unknown token.
 *
 * The media element could make several requests at once, so they must all wait on the same claim.
 *
 * @param {string} token the stream's token
 * @returns {Promise<string | null>} the ID of the claiming window, if any
 */
function claimOwner(token) {
    const pending = pendingClaims.get(token);
    if (pending) return pending.promise;

    /** @type {(clientID: string | null) => void} */
    let resolve = () => {};
    /** @type {Promise<string | null>} */
    const promise = new Promise((r) => (resolve = r));
    pendingClaims.set(token, { promise, resolve });

    setTimeout(() => {
        resolve(null);
        if (pendingClaims.get(token)?.promise === promise) pendingClaims.delete(token);
    }, CLAIM_TIMEOUT * 1000);

    sw.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
        for (const window of windows) {
            window.postMessage({ type: "who-owns", token });
        }
    });
    return promise;
}

/**
 * Asks the owning window for a byte range.
 *
 * @param {Client} owner the owning window
 * @param {string} token the stream's token
 * @param {number} start the first byte
 * @param {number} end the last byte, inclusive
 * @returns {Promise<any>} the window's reply
 */
function requestRange(owner, token, start, end) {
    const channel = new MessageChannel();
    const reply = new Promise((resolve, reject) => {
        channel.port1.onmessage = (event) => resolve(event.data);
        setTimeout(() => reject(new Error("no reply from the page")), OWNER_REPLY_TIMEOUT * 1000);
    });
    owner.postMessage({ type: "range", token, start, end }, [channel.port2]);
    return reply;
}

/**
 * Serves a byte range of a stream.
 *
 * @param {Request} request the media request
 * @param {string} token the stream's token
 * @returns {Promise<Response>} the response
 */
async function serveMedia(request, token) {
    const range = _parseRange(request.headers.get("Range"));
    if (!range) {
        return new Response("Malformed range", { status: 416 });
    }

    const owner = await findOwner(token);
    if (!owner) {
        return new Response("Unknown stream", { status: 404 });
    }

    let reply;
    try {
        const end = range.end ?? range.start + OPEN_ENDED_WINDOW - 1;
        reply = await requestRange(owner, token, range.start, end);
    } catch (e) {
        return new Response(String(e), { status: 504 });
    }

    if (!reply || !reply.ok) {
        const status = reply?.status ?? 500;
        return new Response(reply?.error ?? "Failed to read stream", {
            status,
            headers: status === 416 && reply?.size !== undefined ? { "Content-Range": `bytes */${reply.size}` } : {},
        });
    }

    return new Response(reply.stream ?? reply.buffer, {
        status: 206,
        headers: {
            "Content-Type": reply.mime,
            "Content-Length": String(reply.end - reply.start + 1),
            "Content-Range": `bytes ${reply.start}-${reply.end}/${reply.size}`,
            "Accept-Ranges": "bytes",
            "Cache-Control": "no-store",
        },
    });
}

sw.addEventListener("fetch", (event) => {
    const url = new URL(event.request.url);
    if (url.origin !== sw.location.origin || !url.pathname.startsWith("/__stream/")) return;

    if (url.pathname === "/__stream/player") {
        const token = url.searchParams.get("token") ?? "";
        event.respondWith(
            new Response(
                playerHTML(token, url.searchParams.get("loop") === "1", url.searchParams.get("kind") === "audio"),
                {
                    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
                },
            ),
        );
        return;
    }

    const match = /^\/__stream\/media\/([A-Za-z0-9_-]+)$/.exec(url.pathname);
    if (match) {
        event.respondWith(serveMedia(event.request, match[1]));
        return;
    }

    event.respondWith(new Response("Not found", { status: 404 }));
});
