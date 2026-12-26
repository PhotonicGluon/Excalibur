import { describe, expect, test, vi } from "vitest";

import { EncryptedRangeReader } from "./range-reader";
import { closeSession, handleRangeRequest, hasSession, openSession } from "./sessions";

/** A fake reader over the given plaintext, recording the signal it was given */
function fakeReader(plaintext: Buffer) {
    const signals: AbortSignal[] = [];
    const reader = {
        size: plaintext.length,
        read: vi.fn((start: number, end: number, signal: AbortSignal) => {
            signals.push(signal);
            return new Response(plaintext.subarray(start, end + 1) as unknown as Blob).body!;
        }),
    } as unknown as EncryptedRangeReader;
    return { reader, signals };
}

const PLAINTEXT = Buffer.from("0123456789abcdef");

describe("stream sessions", () => {
    test("serve ranges of the file", async () => {
        const { reader } = fakeReader(PLAINTEXT);
        const token = openSession(reader, "video/mp4");

        const reply = handleRangeRequest(token, 2, 5);
        expect(reply).toMatchObject({ ok: true, size: 16, mime: "video/mp4", start: 2, end: 5 });
        if (!reply.ok) throw new Error("unreachable");
        expect(Buffer.from(await new Response(reply.stream).arrayBuffer()).toString()).toBe("2345");

        closeSession(token);
    });

    test("clamp ranges to the end of the file", () => {
        const { reader } = fakeReader(PLAINTEXT);
        const token = openSession(reader, "video/mp4");
        expect(handleRangeRequest(token, 10, 1_000_000)).toMatchObject({ ok: true, start: 10, end: 15 });
        closeSession(token);
    });

    test("refuse ranges past the end of the file", () => {
        const { reader } = fakeReader(PLAINTEXT);
        const token = openSession(reader, "video/mp4");
        expect(handleRangeRequest(token, 16, 20)).toEqual({
            ok: false,
            status: 416,
            error: "Range not satisfiable",
            size: 16,
        });
        closeSession(token);
    });

    test("refuse unknown or closed sessions", () => {
        const { reader } = fakeReader(PLAINTEXT);
        const token = openSession(reader, "video/mp4");
        expect(hasSession(token)).toBe(true);
        closeSession(token);

        expect(hasSession(token)).toBe(false);
        expect(handleRangeRequest(token, 0, 1)).toMatchObject({ ok: false, status: 404 });
        expect(handleRangeRequest("nope", 0, 1)).toMatchObject({ ok: false, status: 404 });
    });

    test("abort reads in progress when closed", () => {
        const { reader, signals } = fakeReader(PLAINTEXT);
        const token = openSession(reader, "video/mp4");
        handleRangeRequest(token, 0, 3);
        expect(signals[0].aborted).toBe(false);

        closeSession(token);
        expect(signals[0].aborted).toBe(true);
    });

    test("use URL-safe, distinct tokens", () => {
        const { reader } = fakeReader(PLAINTEXT);
        const a = openSession(reader, "video/mp4");
        const b = openSession(reader, "video/mp4");
        expect(a).toMatch(/^[A-Za-z0-9_-]+$/);
        expect(a).not.toBe(b);
        closeSession(a);
        closeSession(b);
    });
});
