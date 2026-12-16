import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { popFetch, popXHR, timedFetch, timedXHR } from "./fetch";

vi.mock("@lib/auth/pop", () => ({
    generatePoPHeader: vi.fn(() => "fake-pop-header"),
}));

const fetchMock = vi.fn();

beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("timedFetch", () => {
    test("passes through a successful response", async () => {
        fetchMock.mockResolvedValue(new Response("ok", { status: 200 }));
        const response = await timedFetch("http://fake.api.url/a");
        expect(response.status).toBe(200);
        expect(await response.text()).toBe("ok");
    });

    test.each(["TimeoutError", "AbortError"])("maps a %s rejection to 408", async (name) => {
        fetchMock.mockRejectedValue(new DOMException("boom", name));
        const response = await timedFetch("http://fake.api.url/a");
        expect(response.status).toBe(408);
    });

    test("maps any other rejection to 418 and keeps the message", async () => {
        fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
        const response = await timedFetch("http://fake.api.url/a");
        expect(response.status).toBe(418);
        expect(await response.text()).toContain("Failed to fetch");
    });

    test("never rejects", async () => {
        fetchMock.mockRejectedValue(new Error("anything"));
        await expect(timedFetch("http://fake.api.url/a")).resolves.toBeInstanceOf(Response);
    });

    test("attaches a signal only when a timeout is given", async () => {
        fetchMock.mockResolvedValue(new Response("", { status: 200 }));

        await timedFetch("http://fake.api.url/a", {}, 3);
        expect(fetchMock.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);

        await timedFetch("http://fake.api.url/a", {}, null);
        expect(fetchMock.mock.calls[1][1].signal).toBeUndefined();
    });

    test("passes the caller's signal through when there is no timeout", async () => {
        fetchMock.mockResolvedValue(new Response("", { status: 200 }));
        const controller = new AbortController();

        await timedFetch("http://fake.api.url/a", { signal: controller.signal }, null);
        expect(fetchMock.mock.calls[0][1].signal).toBe(controller.signal);
    });

    test("aborts when the caller's signal fires, even with a timeout", async () => {
        fetchMock.mockImplementation(
            (_url: string, init: RequestInit) =>
                new Promise((_resolve, reject) => {
                    init.signal!.addEventListener("abort", () => reject(init.signal!.reason));
                }),
        );
        const controller = new AbortController();

        const pending = timedFetch("http://fake.api.url/a", { signal: controller.signal }, 60);
        controller.abort();
        const response = await pending;
        expect(response.status).toBe(408);
        expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
    });

    test("still times out when the caller's signal never fires", async () => {
        fetchMock.mockImplementation(
            (_url: string, init: RequestInit) =>
                new Promise((_resolve, reject) => {
                    init.signal!.addEventListener("abort", () => reject(init.signal!.reason));
                }),
        );
        const controller = new AbortController();

        const response = await timedFetch("http://fake.api.url/a", { signal: controller.signal }, 0.05);
        expect(response.status).toBe(408);
        expect(controller.signal.aborted).toBe(false);
    });

    test("uses 3 seconds by default", async () => {
        const spy = vi.spyOn(AbortSignal, "timeout");
        fetchMock.mockResolvedValue(new Response("", { status: 200 }));
        await timedFetch("http://fake.api.url/a");
        expect(spy).toHaveBeenCalledWith(3000);
        spy.mockRestore();
    });

    test("returns 408 when the request times out", async () => {
        fetchMock.mockImplementation(
            (_url: string, init: RequestInit) =>
                new Promise((_resolve, reject) => {
                    init.signal!.addEventListener("abort", () => reject(init.signal!.reason));
                }),
        );

        const start = Date.now();
        const response = await timedFetch("http://fake.api.url/a", {}, 0.05);
        expect(response.status).toBe(408);
        expect(Date.now() - start).toBeLessThan(1000);
    });
});

describe("popFetch", () => {
    test("adds the PoP header while keeping caller headers", async () => {
        fetchMock.mockResolvedValue(new Response("", { status: 200 }));
        await popFetch("http://fake.api.url/a", Buffer.alloc(16), {
            method: "GET",
            headers: { Authorization: "Bearer t" },
        });

        const init = fetchMock.mock.calls[0][1];
        expect(init.headers).toEqual({ "X-Auth-PoP": "fake-pop-header", Authorization: "Bearer t" });
    });

    test("uses 5 seconds by default and forwards an explicit timeout", async () => {
        const spy = vi.spyOn(AbortSignal, "timeout");
        fetchMock.mockResolvedValue(new Response("", { status: 200 }));

        await popFetch("http://fake.api.url/a", Buffer.alloc(16), { method: "GET" });
        expect(spy).toHaveBeenLastCalledWith(5000);

        await popFetch("http://fake.api.url/a", Buffer.alloc(16), { method: "GET" }, 30);
        expect(spy).toHaveBeenLastCalledWith(30000);

        spy.mockClear();
        await popFetch("http://fake.api.url/a", Buffer.alloc(16), { method: "GET" }, null);
        expect(spy).not.toHaveBeenCalled();
        spy.mockRestore();
    });

    test("returns 408 on timeout", async () => {
        fetchMock.mockRejectedValue(new DOMException("boom", "TimeoutError"));
        const response = await popFetch("http://fake.api.url/a", Buffer.alloc(16), { method: "GET" });
        expect(response.status).toBe(408);
    });
});

describe("XHR helpers", () => {
    class FakeXHR {
        timeout = -1;
        open = vi.fn();
        setRequestHeader = vi.fn();
    }

    beforeEach(() => {
        vi.stubGlobal("XMLHttpRequest", FakeXHR);
    });

    test("timedXHR sets the timeout in milliseconds", () => {
        expect(timedXHR("http://fake.api.url/a", "POST").timeout).toBe(3000);
        expect(timedXHR("http://fake.api.url/a", "POST", 10).timeout).toBe(10000);
    });

    test.each([null, 0])("timedXHR applies no timeout for %s", (timeout) => {
        expect(timedXHR("http://fake.api.url/a", "POST", timeout).timeout).toBe(0);
    });

    test("popXHR defaults to 5 seconds and sets auth headers", () => {
        const xhr = popXHR("http://fake.api.url/a", "tok", Buffer.alloc(16), "POST");
        expect(xhr.timeout).toBe(5000);
        expect((xhr.open as unknown as ReturnType<typeof vi.fn>).mock.calls[0]).toEqual([
            "POST",
            "http://fake.api.url/a",
            true,
        ]);
        const setHeader = xhr.setRequestHeader as unknown as ReturnType<typeof vi.fn>;
        expect(setHeader).toHaveBeenCalledWith("Authorization", "Bearer tok");
        expect(setHeader).toHaveBeenCalledWith("X-Auth-PoP", "fake-pop-header");
    });

    test("popXHR honours a null timeout", () => {
        expect(popXHR("http://fake.api.url/a", "tok", Buffer.alloc(16), "POST", null).timeout).toBe(0);
    });
});
