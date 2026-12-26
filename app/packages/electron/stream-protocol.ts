/*
 * Serves decrypted media for file previews through the custom stream protocol.
 *
 * Unit tested in `electron-transport.test.ts` in the main package.
 */

// Constants
export const STREAM_SCHEME = "excalibur-stream";

/** Maximum number of bytes served for an open-ended range request */
export const OPEN_ENDED_WINDOW = 8 * 1024 * 1024; // 8 MiB

/** How long to wait for the owning window to answer a range request */
const OWNER_REPLY_TIMEOUT = 30;

// Types
export type StreamHead =
    | { ok: true; size: number; mime: string; start: number; end: number }
    | { ok: false; status: number; error: string; size?: number };

export type SendToOwner<Owner> = (owner: Owner, channel: string, ...args: unknown[]) => void;

/** What a pending request is waiting for */
interface Waiter {
    resolve: (value: unknown) => void;
    reject: (error: Error) => void;
}

interface PendingRequest<Owner> {
    owner: Owner;
    waiter: Waiter | null;
}

// Helper functions
/**
 * Parses a `Range` header.
 *
 * If the header is `null`, it means the whole file.
 *
 * @param value the header's value
 * @returns the range (`end` is `null` when open-ended), or `null` if it is malformed or not a
 * single range
 */
function _parseRange(value: string | null): { start: number; end: number | null } | null {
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

// Main class
/**
 * The main-process side of the custom streaming protocol.
 */
export class StreamProtocol<Owner> {
    /** Map of stream tokens to owners */
    private readonly owners = new Map<string, Owner>();
    /** Map of request IDs to pending requests */
    private readonly pending = new Map<number, PendingRequest<Owner>>();

    /** Function that sends a message to a window */
    private readonly send: SendToOwner<Owner>;
    private readonly timeout: number;

    private nextID = 1;

    /**
     * Constructor for the custom streaming protocol.
     *
     * @param send sends a message to a window
     * @param timeout how long to wait for the window to answer, in milliseconds
     */
    constructor(send: SendToOwner<Owner>, timeout: number = OWNER_REPLY_TIMEOUT * 1000) {
        this.send = send;
        this.timeout = timeout;
    }

    // Properties
    /** @returns the number of requests in progress */
    get pendingCount(): number {
        return this.pending.size;
    }

    // Private methods
    /**
     * Waits for the window's next answer to a request.
     *
     * @param id the request's ID
     * @returns a promise which resolves to the answer
     */
    private wait(id: number): Promise<unknown> {
        const request = this.pending.get(id);
        if (!request) {
            return Promise.reject(new Error("The request was cancelled"));
        }

        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                request.waiter = null;
                reject(new Error("No reply from the window"));
            }, this.timeout);

            request.waiter = {
                resolve: (value) => {
                    clearTimeout(timer);
                    resolve(value);
                },
                reject: (error) => {
                    clearTimeout(timer);
                    reject(error);
                },
            };
        });
    }

    /**
     * Passes an answer to the request waiting for it, if any.
     *
     * @param id the request's ID
     * @param settle what to do with the waiter
     */
    private settle(id: number, settle: (waiter: Waiter) => void) {
        const request = this.pending.get(id);
        const waiter = request?.waiter;
        if (!request || !waiter) {
            return;
        }

        request.waiter = null;
        settle(waiter);
    }

    // Main methods
    /**
     * Records that a window owns a stream.
     *
     * @param token the stream's token
     * @param owner the window
     */
    register(token: string, owner: Owner) {
        this.owners.set(token, owner);
    }

    /**
     * Forgets a stream.
     *
     * @param token the stream's token
     */
    unregister(token: string) {
        this.owners.delete(token);
    }

    /**
     * Forgets everything about a window and fails all its pending requests.
     *
     * @param owner the window
     */
    forgetOwner(owner: Owner) {
        for (const [token, tokenOwner] of this.owners) {
            if (tokenOwner === owner) {
                this.owners.delete(token);
            }
        }

        for (const [id, request] of this.pending) {
            if (request.owner === owner) {
                request.waiter?.reject(new Error("The window was closed"));
                this.pending.delete(id);
            }
        }
    }

    /**
     * Handles a reply's metadata (i.e., the reply's `HEAD` message) from a window.
     *
     * @param id the request's ID
     * @param head the metadata
     */
    onHead(id: number, head: StreamHead) {
        this.settle(id, (waiter) => waiter.resolve(head));
    }

    /**
     * Handles a piece of a reply from a window.
     *
     * @param id the request's ID
     * @param chunk the piece, or `null` at the end
     */
    onData(id: number, chunk: Uint8Array | null) {
        this.settle(id, (waiter) => waiter.resolve(chunk));
    }

    /**
     * Handles a failure from a window.
     *
     * @param id the request's ID
     * @param message why it failed
     */
    onError(id: number, message: string) {
        this.settle(id, (waiter) => waiter.reject(new Error(message)));
    }

    /**
     * Answers a request for the custom stream.
     *
     * Handles only requests of the form `media/<token>` (i.e., host of `media` and path of
     * `<token>`).
     *
     * @param request the request
     * @returns the response
     */
    async handle(request: Request): Promise<Response> {
        const url = new URL(request.url);
        const match = url.host === "media" ? /^\/([A-Za-z0-9_-]+)$/.exec(url.pathname) : null;
        if (!match) {
            return new Response("Not found", { status: 404 });
        }
        const token = match[1];

        const range = _parseRange(request.headers.get("Range"));
        if (!range) {
            return new Response("Malformed range", { status: 416 });
        }

        const owner = this.owners.get(token);
        if (owner === undefined) {
            return new Response("Unknown stream", { status: 404 });
        }

        const id = this.nextID++;
        this.pending.set(id, { owner, waiter: null });
        const end = range.end ?? range.start + OPEN_ENDED_WINDOW - 1;

        let head: StreamHead;
        try {
            const reply = this.wait(id);
            this.send(owner, "excalibur_stream:open", id, token, range.start, end);
            head = (await reply) as StreamHead;
        } catch (e) {
            this.pending.delete(id);
            return new Response(String((e as Error).message), { status: 504 });
        }

        if (!head.ok) {
            this.pending.delete(id);
            return new Response(head.error, {
                status: head.status,
                headers:
                    head.status === 416 && head.size !== undefined ? { "Content-Range": `bytes */${head.size}` } : {},
            });
        }

        const body = new ReadableStream<Uint8Array>({
            pull: async (controller) => {
                try {
                    const next = this.wait(id);
                    this.send(owner, "excalibur_stream:pull", id);
                    const chunk = (await next) as Uint8Array | null;
                    if (chunk === null) {
                        this.pending.delete(id);
                        controller.close();
                    } else {
                        controller.enqueue(new Uint8Array(chunk));
                    }
                } catch (e) {
                    this.pending.delete(id);
                    controller.error(e);
                }
            },
            cancel: () => {
                if (this.pending.delete(id)) {
                    this.send(owner, "excalibur_stream:cancel", id);
                }
            },
        });

        return new Response(body, {
            status: 206,
            headers: {
                "Content-Type": head.mime,
                "Content-Length": String(head.end - head.start + 1),
                "Content-Range": `bytes ${head.start}-${head.end}/${head.size}`,
                "Accept-Ranges": "bytes",
                "Cache-Control": "no-store",
            },
        });
    }
}
