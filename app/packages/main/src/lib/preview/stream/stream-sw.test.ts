/**
 * Tests for `public/stream-sw.js`, run against a fake worker scope.
 */
import { beforeAll, describe, expect, test, vi } from "vitest";

const ORIGIN = "http://localhost";

type Handler = (event: unknown) => void;
const handlers: Record<string, Handler> = {};

// Setup
/** A fake window client that answers range requests with the given content */
class FakeClient {
    readonly id: string;
    readonly received: { type: string; token: string; start?: number; end?: number }[] = [];
    /** Content to serve; `null` to never answer */
    content: Buffer | null;
    /** Whether to answer `who-owns` messages by registering the token */
    claimTokens: string[] = [];

    constructor(id: string, content: Buffer | null) {
        this.id = id;
        this.content = content;
    }

    postMessage(message: { type: string; token: string; start: number; end: number }, transfer?: MessagePort[]) {
        this.received.push(message);
        if (message.type === "who-owns" && this.claimTokens.includes(message.token)) {
            sendMessage({ type: "register", token: message.token }, this);
        }
        if (message.type !== "range" || !this.content) return;

        const port = transfer![0];
        const size = this.content.length;
        if (message.start >= size) {
            port.postMessage({ ok: false, status: 416, error: "Range not satisfiable", size });
            return;
        }
        const end = Math.min(message.end, size - 1);
        const bytes = this.content.subarray(message.start, end + 1);
        const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length);
        port.postMessage({ ok: true, size, mime: "video/mp4", start: message.start, end, buffer });
    }
}

const clients = new Map<string, FakeClient>();

/** Sends a message to the worker as if from a window */
function sendMessage(data: unknown, source: FakeClient | null, ports: MessagePort[] = []) {
    handlers.message({ data, source, ports });
}

/** Registers a token with the worker on behalf of a client, waiting for the acknowledgement */
async function register(token: string, client: FakeClient) {
    const channel = new MessageChannel();
    const ack = new Promise((resolve) => (channel.port1.onmessage = (e) => resolve(e.data)));
    sendMessage({ type: "register", token }, client, [channel.port2]);
    expect(await ack).toEqual({ ok: true });
    channel.port1.close();
}

/** Dispatches a fetch event, returning the response (or `undefined` if the worker ignored it) */
async function fetchFromWorker(path: string, headers: Record<string, string> = {}): Promise<Response | undefined> {
    let response: Promise<Response> | undefined;
    handlers.fetch({
        request: new Request(`${ORIGIN}${path}`, { headers }),
        respondWith: (r: Response | Promise<Response>) => (response = Promise.resolve(r)),
    });
    return response;
}

// Main tests
const CONTENT = Buffer.from("0123456789".repeat(10)); // 100 bytes

beforeAll(async () => {
    vi.stubGlobal("self", {
        location: { origin: ORIGIN },
        addEventListener: (type: string, handler: Handler) => (handlers[type] = handler),
        skipWaiting: vi.fn(),
        clients: {
            claim: vi.fn(async () => {}),
            get: async (id: string) => clients.get(id),
            matchAll: async () => [...clients.values()],
        },
    });
    // @ts-expect-error -- plain JavaScript without type declarations
    await import("../../../../public/stream-sw.js");
});

describe("streaming Service Worker", () => {
    test("ignores requests outside its paths", async () => {
        expect(await fetchFromWorker("/index.html")).toBeUndefined();
        expect(await fetchFromWorker("/assets/app.js")).toBeUndefined();
    });

    test("serves a player page for a token", async () => {
        const response = (await fetchFromWorker("/__stream/player?token=abc123"))!;
        expect(response.status).toBe(200);
        expect(response.headers.get("Content-Type")).toContain("text/html");
        const html = await response.text();
        expect(html).toContain('src="/__stream/media/abc123"');
        expect(html).toContain("<video");
    });

    test("escapes the token in the player page", async () => {
        const html = await (await fetchFromWorker('/__stream/player?token="><script>alert(1)</script>'))!.text();
        expect(html).not.toContain("<script>alert(1)</script>");
    });

    test("loops the video only when asked to", async () => {
        const plain = await (await fetchFromWorker("/__stream/player?token=abc123"))!.text();
        const looping = await (await fetchFromWorker("/__stream/player?token=abc123&loop=1"))!.text();
        expect(plain).not.toMatch(/<video[^>]*\sloop[\s>]/);
        expect(looping).toMatch(/<video[^>]*\sloop[\s>]/);
    });

    test("shows audio in an <audio> element, with looping capabilities", async () => {
        const html = await (await fetchFromWorker("/__stream/player?token=abc123&kind=audio"))!.text();
        expect(html).toMatch(/<audio[^>]*src="\/__stream\/media\/abc123"/);
        expect(html).not.toContain("<video");
        expect(html).not.toMatch(/<audio[^>]*\sautoplay[\s>]/);
        expect(html).not.toMatch(/<audio[^>]*\sloop[\s>]/);

        const looping = await (await fetchFromWorker("/__stream/player?token=abc123&kind=audio&loop=1"))!.text();
        expect(looping).toMatch(/<audio[^>]*\sloop[\s>]/);
    });

    test("plays video as soon as it can", async () => {
        const html = await (await fetchFromWorker("/__stream/player?token=abc123&kind=other"))!.text();
        expect(html).toMatch(/<video[^>]*\sautoplay[\s>]/);
    });

    test("only allows its parent window to change whether the video loops", async () => {
        const html = await (await fetchFromWorker("/__stream/player?token=abc123"))!.text();
        const script = /<script>([\s\S]*)<\/script>/.exec(html)![1];

        // Run the page's script against a fake window
        const video = { loop: false, addEventListener: vi.fn(), currentTime: 0, duration: 1, error: null };
        const parent = { postMessage: vi.fn() };
        const listeners: ((event: unknown) => void)[] = [];
        const fakeWindow = {
            addEventListener: (_: string, listener: (event: unknown) => void) => listeners.push(listener),
        };
        new Function("document", "window", "parent", "location", script)(
            { querySelector: () => video },
            fakeWindow,
            parent,
            { origin: ORIGIN },
        );
        const post = (data: unknown, origin = ORIGIN, source: unknown = parent) =>
            listeners.forEach((listener) => listener({ data, origin, source }));

        post({ type: "stream-player-control", seek: 42 });
        expect(video.currentTime).toBe(42);

        post({ type: "stream-player-control", loop: true });
        expect(video.loop).toBe(true);
        post({ type: "stream-player-control", loop: false });
        expect(video.loop).toBe(false);

        post({ type: "stream-player-control", loop: true }, "https://evil.example");
        post({ type: "stream-player-control", loop: true }, ORIGIN, { postMessage: vi.fn() });
        post({ type: "stream-player-control", loop: "yes" });
        post({ type: "something-else", loop: true });
        expect(video.loop).toBe(false);
    });

    test("serves a requested range from the owning window", async () => {
        const client = new FakeClient("client-a", CONTENT);
        clients.set(client.id, client);
        await register("tokenA", client);

        const response = (await fetchFromWorker("/__stream/media/tokenA", { Range: "bytes=10-19" }))!;
        expect(response.status).toBe(206);
        expect(response.headers.get("Content-Range")).toBe("bytes 10-19/100");
        expect(response.headers.get("Content-Length")).toBe("10");
        expect(response.headers.get("Accept-Ranges")).toBe("bytes");
        expect(response.headers.get("Content-Type")).toBe("video/mp4");
        expect(await response.text()).toBe("0123456789");
    });

    test("caps open-ended ranges to a window", async () => {
        const client = new FakeClient("client-b", CONTENT);
        clients.set(client.id, client);
        await register("tokenB", client);

        const response = (await fetchFromWorker("/__stream/media/tokenB", { Range: "bytes=5-" }))!;
        expect(response.status).toBe(206);
        const request = client.received.find((m) => m.type === "range")!;
        expect(request.end).toBe(5 + 8 * 1024 * 1024 - 1);
        expect(response.headers.get("Content-Range")).toBe("bytes 5-99/100");
    });

    test("treats missing Range header as the whole file", async () => {
        const client = new FakeClient("client-c", CONTENT);
        clients.set(client.id, client);
        await register("tokenC", client);

        const response = (await fetchFromWorker("/__stream/media/tokenC"))!;
        expect(response.status).toBe(206);
        expect((await response.arrayBuffer()).byteLength).toBe(100);
    });

    test.each(["bytes=abc", "bytes=10-5", "bytes=0-1,5-6", "items=0-1"])(
        "rejects malformed range %s",
        async (range) => {
            const response = (await fetchFromWorker("/__stream/media/tokenA", { Range: range }))!;
            expect(response.status).toBe(416);
        },
    );

    test("passes on unsatisfiable ranges with the file size", async () => {
        const response = (await fetchFromWorker("/__stream/media/tokenA", { Range: "bytes=500-600" }))!;
        expect(response.status).toBe(416);
        expect(response.headers.get("Content-Range")).toBe("bytes */100");
    });

    test("asks windows to claim tokens it does not know (e.g., after a restart)", async () => {
        const client = new FakeClient("client-d", CONTENT);
        client.claimTokens = ["lostToken"];
        clients.set(client.id, client);

        const response = (await fetchFromWorker("/__stream/media/lostToken", { Range: "bytes=0-3" }))!;
        expect(client.received.some((m) => m.type === "who-owns" && m.token === "lostToken")).toBe(true);
        expect(response.status).toBe(206);
        expect(await response.text()).toBe("0123");
    });

    test("shares one claim between concurrent requests for a lost token", async () => {
        const client = new FakeClient("client-f", CONTENT);
        clients.set(client.id, client);

        const responses = [0, 4].map((start) =>
            fetchFromWorker("/__stream/media/sharedToken", { Range: `bytes=${start}-${start + 3}` }),
        );
        await register("sharedToken", client);

        expect((await Promise.all(responses)).map((r) => r!.status)).toEqual([206, 206]);
    });

    test("answers 404 for tokens nobody claims", async () => {
        const response = (await fetchFromWorker("/__stream/media/nobodysToken", { Range: "bytes=0-3" }))!;
        expect(response.status).toBe(404);
    }, 10_000);

    test("forgets unregistered tokens", async () => {
        const client = new FakeClient("client-e", CONTENT);
        clients.set(client.id, client);
        await register("tokenE", client);
        sendMessage({ type: "unregister", token: "tokenE" }, client);

        const response = (await fetchFromWorker("/__stream/media/tokenE", { Range: "bytes=0-3" }))!;
        expect(response.status).toBe(404);
    }, 10_000);

    test("answers 404 for other paths in its scope", async () => {
        expect((await fetchFromWorker("/__stream/elsewhere"))!.status).toBe(404);
    });
});
