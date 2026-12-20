/**
 * Tests for streaming through the custom streaming protocol: the main-process side
 * (`packages/electron/stream-protocol.ts`) connected to the window's side (`electron-transport.ts`)
 * through a fake IPC bridge.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { OPEN_ENDED_WINDOW, STREAM_SCHEME, StreamProtocol } from "../../../../../electron/stream-protocol";
import {
    ExcaliburStreamBridge,
    STREAM_SCHEME as STREAM_SCHEME_ON_MAIN,
    resetElectronTransport,
    startElectronStream,
} from "./electron-transport";
import { EncryptedRangeReader } from "./range-reader";
import { closeSession, openSession } from "./sessions";

// Constants
const WINDOW = "window-1";
const CONTENT = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 251));

// Setup
/** A fake reader that serves `CONTENT` in pieces of `pieceSize` bytes, recording cancellations */
function fakeReader(pieceSize = 100) {
    const cancelled = vi.fn();
    const reader = {
        size: CONTENT.length,
        read: (start: number, end: number) => {
            let offset = start;
            return new ReadableStream<Uint8Array>({
                pull(controller) {
                    if (offset > end) {
                        controller.close();
                        return;
                    }
                    const last = Math.min(offset + pieceSize - 1, end);
                    controller.enqueue(new Uint8Array(CONTENT.subarray(offset, last + 1)));
                    offset = last + 1;
                },
                cancel: cancelled,
            });
        },
    } as EncryptedRangeReader;
    return { reader, cancelled };
}

/** Connects a protocol and a window's bridge, like in the Electron `main.ts` and `preload.ts` */
function connect(options: { mute?: boolean } = {}) {
    const handlers: {
        open?: (id: number, token: string, start: number, end: number) => void;
        pull?: (id: number) => void;
        cancel?: (id: number) => void;
    } = {};
    const sent: string[] = [];

    const protocol = new StreamProtocol<string>((_owner, channel, ...args) => {
        sent.push(channel);
        if (options.mute) {
            return;
        }

        // IPC is asynchronous
        queueMicrotask(() => {
            if (channel === "excalibur_stream:open") handlers.open?.(...(args as [number, string, number, number]));
            if (channel === "excalibur_stream:pull") handlers.pull?.(args[0] as number);
            if (channel === "excalibur_stream:cancel") handlers.cancel?.(args[0] as number);
        });
    }, 200);

    const bridge: ExcaliburStreamBridge = {
        register: (token) => protocol.register(token, WINDOW),
        unregister: (token) => protocol.unregister(token),
        onOpen: (callback) => (handlers.open = callback),
        onPull: (callback) => (handlers.pull = callback),
        onCancel: (callback) => (handlers.cancel = callback),
        sendHead: (id, head) => queueMicrotask(() => protocol.onHead(id, head as never)),
        sendData: (id, chunk) => queueMicrotask(() => protocol.onData(id, chunk)),
        sendError: (id, message) => queueMicrotask(() => protocol.onError(id, message)),
    };
    return { protocol, bridge, sent };
}

/** Requests a URL through the protocol */
function request(protocol: StreamProtocol<string>, url: string, range?: string) {
    return protocol.handle(new Request(url, { headers: range ? { Range: range } : {} }));
}

let tokens: string[] = [];

/** Opens a session and serves it through the bridge */
function serve(bridge: ExcaliburStreamBridge, reader: EncryptedRangeReader) {
    const token = openSession(reader, "video/webm");
    tokens.push(token);
    return { token, ...startElectronStream(bridge, token) };
}

// Main tests
beforeAll(() => {
    // Make sure the Electron protocol's stream scheme matches the one used in the main process
    if (STREAM_SCHEME !== STREAM_SCHEME_ON_MAIN) {
        throw new Error("Scheme mismatch");
    }
});

beforeEach(() => {
    resetElectronTransport();
    tokens = [];
});

afterEach(() => {
    tokens.forEach(closeSession);
});

describe(`${STREAM_SCHEME}:// protocol`, () => {
    test("serves a range from the owning window", async () => {
        const { protocol, bridge } = connect();
        const { url } = serve(bridge, fakeReader().reader);
        expect(url).toMatch(new RegExp(`^${STREAM_SCHEME}://media/[A-Za-z0-9_-]+$`));

        const response = await request(protocol, url, "bytes=150-449");
        expect(response.status).toBe(206);
        expect(response.headers.get("Content-Range")).toBe("bytes 150-449/1000");
        expect(response.headers.get("Content-Length")).toBe("300");
        expect(response.headers.get("Content-Type")).toBe("video/webm");
        expect(response.headers.get("Accept-Ranges")).toBe("bytes");

        const body = Buffer.from(await response.arrayBuffer());
        expect(body.equals(CONTENT.subarray(150, 450))).toBe(true);
        expect(protocol.pendingCount).toBe(0);
    });

    test("sends the body a piece at a time, as it is read", async () => {
        const { protocol, bridge, sent } = connect();
        const { url } = serve(bridge, fakeReader(100).reader);

        const response = await request(protocol, url, "bytes=0-999");
        const reader = response.body!.getReader();
        await reader.read();
        const pullsAfterOneRead = sent.filter((c) => c === "excalibur_stream:pull").length;
        expect(pullsAfterOneRead).toBeLessThanOrEqual(2); // Not the whole file up front

        await reader.cancel();
    });

    test("limits open-ended ranges to the end of the file", async () => {
        const { protocol, bridge } = connect();
        const { url } = serve(bridge, fakeReader().reader);

        const response = await request(protocol, url, "bytes=900-");
        expect(response.headers.get("Content-Range")).toBe("bytes 900-999/1000");
        expect((await response.arrayBuffer()).byteLength).toBe(100);
        expect(OPEN_ENDED_WINDOW).toBe(8 * 1024 * 1024);
    });

    test("treats a missing Range header as the whole file", async () => {
        const { protocol, bridge } = connect();
        const { url } = serve(bridge, fakeReader().reader);

        const response = await request(protocol, url);
        expect(response.status).toBe(206);
        expect((await response.arrayBuffer()).byteLength).toBe(1000);
    });

    test("passes on un-satisfiable ranges wrt the file size", async () => {
        const { protocol, bridge } = connect();
        const { url } = serve(bridge, fakeReader().reader);

        const response = await request(protocol, url, "bytes=1000-1100");
        expect(response.status).toBe(416);
        expect(response.headers.get("Content-Range")).toBe("bytes */1000");
    });

    test("rejects malformed ranges", async () => {
        const { protocol, bridge } = connect();
        const { url } = serve(bridge, fakeReader().reader);
        expect((await request(protocol, url, "bytes=9-3")).status).toBe(416);
    });

    test.each([`${STREAM_SCHEME}://media/unknown`, `${STREAM_SCHEME}://other/abc`, `${STREAM_SCHEME}://media/a/b`])(
        "answers 404 for %s",
        async (url) => {
            const { protocol } = connect();
            expect((await request(protocol, url, "bytes=0-1")).status).toBe(404);
        },
    );

    test("stops serving a stream once closed", async () => {
        const { protocol, bridge } = connect();
        const { url, close } = serve(bridge, fakeReader().reader);
        close();
        expect((await request(protocol, url, "bytes=0-1")).status).toBe(404);
    });

    test("tells the window to stop reading when the player cancels", async () => {
        const { protocol, bridge, sent } = connect();
        const { reader, cancelled } = fakeReader(100);
        const { url } = serve(bridge, reader);

        const response = await request(protocol, url, "bytes=0-999");
        const bodyReader = response.body!.getReader();
        await bodyReader.read();
        await bodyReader.cancel();

        expect(sent).toContain("excalibur_stream:cancel");
        await vi.waitFor(() => expect(cancelled).toHaveBeenCalled());
        expect(protocol.pendingCount).toBe(0);
    });

    test("fails the body if the window cannot read", async () => {
        const { protocol, bridge } = connect();
        const reader = {
            size: 1000,
            read: () =>
                new ReadableStream({
                    pull: (controller) => controller.error(new Error("chunk authentication failed")),
                }),
        } as unknown as EncryptedRangeReader;
        const { url } = serve(bridge, reader);

        const response = await request(protocol, url, "bytes=0-9");
        await expect(response.arrayBuffer()).rejects.toThrow("chunk authentication failed");
        expect(protocol.pendingCount).toBe(0);
    });

    test("answers 504 if the window does not reply", async () => {
        const { protocol, bridge } = connect({ mute: true });
        const { url } = serve(bridge, fakeReader().reader);

        const response = await request(protocol, url, "bytes=0-9");
        expect(response.status).toBe(504);
        expect(protocol.pendingCount).toBe(0);
    });

    test("forgets a closed window's streams, and fails its requests", async () => {
        const { protocol, bridge } = connect();
        const { url } = serve(bridge, fakeReader(100).reader);

        const response = await request(protocol, url, "bytes=0-999");
        const bodyReader = response.body!.getReader();
        await bodyReader.read();

        protocol.forgetOwner(WINDOW);
        await expect(
            // Busy waiting for the next chunk
            (async () => {
                for (;;) if ((await bodyReader.read()).done) break;
            })(),
        ).rejects.toThrow();
        expect((await request(protocol, url, "bytes=0-1")).status).toBe(404);
        expect(protocol.pendingCount).toBe(0);
    });
});
