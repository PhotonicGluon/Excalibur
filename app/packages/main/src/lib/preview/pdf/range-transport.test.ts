import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, test, vi } from "vitest";

import { makePDF } from "../../../test/make-pdf";
import { RangeSource, createRangeTransport } from "./range-transport";

/** A source over the given bytes, recording the ranges and signals it was given */
function fakeSource(bytes: Buffer) {
    const signals: AbortSignal[] = [];
    const read = vi.fn((start: number, end: number, signal?: AbortSignal) => {
        signals.push(signal!);
        return new Response(new Uint8Array(bytes.subarray(start, end + 1))).body!;
    });
    return { source: { size: bytes.length, read } satisfies RangeSource, read, signals };
}

function failingSource(size: number): RangeSource {
    return {
        size,
        read: () => new ReadableStream({ start: (controller) => controller.error(new Error("offline")) }),
    };
}

/** Makes a transport which passes what it receives to the returned mocks */
function listen(source: RangeSource) {
    const onError = vi.fn();
    const transport = createRangeTransport(pdfjs, source, onError);
    const onData = vi.spyOn(transport, "onDataRange").mockImplementation(() => {});
    return { transport, onData, onError };
}

describe("PDF range transport", () => {
    test("has the length of the source", () => {
        const { transport } = listen(fakeSource(Buffer.from("0123456789")).source);
        expect(transport.length).toBe(10);
    });

    test("reads up to, but not including, the end offset", async () => {
        const { source, read } = fakeSource(Buffer.from("0123456789"));
        const { transport, onData } = listen(source);

        transport.requestDataRange(2, 6);

        await vi.waitFor(() => expect(onData).toHaveBeenCalled());
        expect(read).toHaveBeenCalledWith(2, 5, expect.any(AbortSignal));
        const [begin, chunk] = onData.mock.calls[0];
        expect(begin).toBe(2);
        expect(Buffer.from(chunk!).toString()).toBe("2345");
    });

    test("reports only the first failed read, and stops the others", async () => {
        const { transport, onData, onError } = listen(failingSource(10));

        transport.requestDataRange(0, 5);
        transport.requestDataRange(5, 10);

        await vi.waitFor(() => expect(onError).toHaveBeenCalled());
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(onError).toHaveBeenCalledExactlyOnceWith(new Error("offline"));
        expect(onData).not.toHaveBeenCalled();
    });

    test("delivers nothing once aborted", async () => {
        const { source, signals } = fakeSource(Buffer.from("0123456789"));
        const { transport, onData, onError } = listen(source);

        transport.requestDataRange(0, 5);
        transport.abort();

        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(signals[0].aborted).toBe(true);
        expect(onData).not.toHaveBeenCalled();
        expect(onError).not.toHaveBeenCalled();
    });

    test("lets pdf.js open a document without reading all of it", async () => {
        const bytes = Buffer.from(makePDF(1, { padding: 500_000 }));
        const { source, read } = fakeSource(bytes);
        const onError = vi.fn();

        const task = pdfjs.getDocument({
            range: createRangeTransport(pdfjs, source, onError),
            rangeChunkSize: 65536,
            disableAutoFetch: true,
            disableStream: true,
        });
        const document = await task.promise;
        await document.getPage(1);

        expect(document.numPages).toBe(1);
        expect(onError).not.toHaveBeenCalled();
        const fetched = read.mock.calls.reduce((total, [start, end]) => total + end - start + 1, 0);
        expect(fetched).toBeLessThan(bytes.length);

        await task.destroy();
    });
});
