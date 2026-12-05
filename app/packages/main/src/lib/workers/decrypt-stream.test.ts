import { expose } from "comlink";
import { beforeAll, describe, expect, it, vi } from "vitest";

import ExEF from "@lib/crypto/exef";

import type { DecryptionProcessor } from "./decrypt-stream";

vi.mock("comlink", () => ({ expose: vi.fn() }));

const VAULT_KEY = Buffer.from("1".repeat(24), "utf-8");
const E2EE_KEY = Buffer.from("2".repeat(24), "utf-8");

/** Creates a stream that yields the data in pieces of at most `pieceSize` bytes */
function streamOf(data: Buffer, pieceSize: number): ReadableStream<Uint8Array> {
    return new ReadableStream<Uint8Array>({
        start(controller) {
            for (let i = 0; i < data.length; i += pieceSize) {
                controller.enqueue(data.subarray(i, i + pieceSize));
            }
            controller.close();
        },
    });
}

describe("decryption worker", () => {
    let processor: DecryptionProcessor;

    beforeAll(async () => {
        await import("./decrypt-stream");
        processor = vi.mocked(expose).mock.calls[0][0] as DecryptionProcessor;
    });

    describe.each([
        ["empty", Buffer.alloc(0)],
        ["non-empty", Buffer.from("Hello World!", "utf-8")],
    ])("%s file", (_, pt) => {
        describe.each([
            ["doubly encrypted", E2EE_KEY],
            ["vault encrypted only", null],
        ])("%s", (_, e2eeKey) => {
            it.each([1, 1024])("should decrypt when received in pieces of %i bytes", async (pieceSize) => {
                let data = await new ExEF(VAULT_KEY).encrypt(pt);
                if (e2eeKey) {
                    data = await new ExEF(e2eeKey).encrypt(data);
                }

                const blob = await processor.processStream(
                    streamOf(data, pieceSize),
                    VAULT_KEY,
                    e2eeKey,
                    pt.length,
                    () => {},
                );
                expect(Buffer.from(await blob.arrayBuffer()).toString("hex")).toBe(pt.toString("hex"));
            });
        });
    });

    it("should reject a header-only stream", async () => {
        const data = (await new ExEF(E2EE_KEY).encrypt(Buffer.alloc(0))).subarray(0, 56);
        await expect(processor.processStream(streamOf(data, 1024), VAULT_KEY, E2EE_KEY, 0, () => {})).rejects.toThrow(
            "incomplete ExEF data",
        );
    });
});
