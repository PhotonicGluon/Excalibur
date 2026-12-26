import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { EncryptedRangeReader } from "./range-reader";

/** A fake worker which acknowledges registrations only while it is healthy */
class FakeWorker {
    state: ServiceWorkerState = "activated";
    healthy = true;

    postMessage(_message: unknown, ports?: MessagePort[]) {
        if (this.healthy && this.state !== "redundant") ports?.[0].postMessage({ ok: true });
    }
}

let workers: FakeWorker[];
const reader = {} as EncryptedRangeReader;

beforeEach(() => {
    vi.resetModules();
    workers = [];

    let registration: { scope: string; active: FakeWorker; unregister: () => Promise<boolean> } | undefined;
    const serviceWorker = {
        addEventListener: vi.fn(),
        startMessages: vi.fn(),
        register: async () => {
            if (!registration) {
                workers.push(new FakeWorker());
                registration = {
                    scope: "http://localhost/__stream/",
                    active: workers[workers.length - 1],
                    unregister: async () => {
                        registration = undefined;
                        return true;
                    },
                };
            }
            return registration;
        },
        getRegistration: async () => registration,
    };
    vi.stubGlobal("navigator", { serviceWorker });
    vi.stubGlobal("window", { isSecureContext: true, location: { protocol: "http:" } });
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe("startStream", () => {
    test("reuses a working worker", async () => {
        const { startStream } = await import("./transport");
        await startStream(reader, "video/mp4");
        await startStream(reader, "video/mp4");
        expect(workers).toHaveLength(1);
    });

    test("replaces a redundant worker", async () => {
        const { startStream } = await import("./transport");
        await startStream(reader, "video/mp4");
        workers[0].state = "redundant";

        await expect(startStream(reader, "video/mp4")).resolves.toMatchObject({ kind: "player" });
        expect(workers).toHaveLength(2);
    });

    test("replaces an unresponsive worker", async () => {
        const { startStream } = await import("./transport");
        await startStream(reader, "video/mp4");
        workers[0].healthy = false;

        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        const stream = startStream(reader, "video/mp4");
        await vi.advanceTimersByTimeAsync(5000);

        await expect(stream).resolves.toMatchObject({ kind: "player" });
        expect(workers).toHaveLength(2);
    });
});
