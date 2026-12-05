import { expose } from "comlink";
import { beforeAll, describe, expect, it, vi } from "vitest";

import ExEF, { ExEFv4 } from "@lib/crypto/exef";
import { SAMPLE_V4_EMPTY } from "@lib/crypto/exef/v4.test";

import type { EncryptionProcessor } from "./encrypt-stream";

vi.mock("comlink", () => ({ expose: vi.fn() }));
vi.mock("randombytes", () => ({ default: (size: number) => Buffer.alloc(size, 0xab) })); // Fix salt for deterministic

const VAULT_KEY = Buffer.from("1".repeat(24), "utf-8");
const E2EE_KEY = Buffer.from("2".repeat(24), "utf-8");
const SALT = Buffer.alloc(32, 0xab);

/** Creates a stream that yields the given chunks */
function streamOf(...chunks: Buffer[]): ReadableStream<Buffer> {
    return new ReadableStream<Buffer>({
        start(controller) {
            chunks.forEach((chunk) => controller.enqueue(chunk));
            controller.close();
        },
    });
}

/** Computes the expected double encryption using the one-shot (non-streaming) API */
async function doubleEncrypt(pt: Buffer): Promise<Buffer> {
    const inner = await new ExEFv4(VAULT_KEY, SALT, 192).encrypt(pt);
    return await new ExEFv4(E2EE_KEY, SALT, 192).encrypt(inner);
}

describe("encryption worker", () => {
    let processor: EncryptionProcessor;

    beforeAll(async () => {
        await import("./encrypt-stream");
        processor = vi.mocked(expose).mock.calls[0][0] as EncryptionProcessor;
    });

    async function run(stream: ReadableStream<Buffer>, size: number): Promise<Buffer> {
        const blob = await processor.processStream(stream, VAULT_KEY, E2EE_KEY, size, 192, 16, () => {});
        return Buffer.from(await blob.arrayBuffer());
    }

    it("should doubly encrypt a non-empty stream", async () => {
        const pt = Buffer.from("Hello World!", "utf-8");
        const output = await run(streamOf(pt), pt.length);
        expect(output.toString("hex")).toBe((await doubleEncrypt(pt)).toString("hex"));
    });

    it("should reject a stream shorter than the declared size", async () => {
        await expect(run(streamOf(Buffer.from("Hello", "utf-8")), 12)).rejects.toThrow(
            "plaintext supplied is less than declared length",
        );
    });

    // An empty file's `blob.stream()` yields no chunks, but other sources might yield an empty one
    describe.each([
        ["no chunks", () => streamOf()],
        ["an empty blob's stream", () => new Blob([]).stream() as unknown as ReadableStream<Buffer>],
        ["a single empty chunk", () => streamOf(Buffer.alloc(0))],
    ])("empty input given as %s", (_, makeStream) => {
        it("should doubly encrypt it", async () => {
            const output = await run(makeStream(), 0);
            expect(output.toString("hex")).toBe((await doubleEncrypt(Buffer.alloc(0))).toString("hex"));
        });

        it("should wrap `SAMPLE_V4_EMPTY` in the E2EE layer", async () => {
            const output = await run(makeStream(), 0);
            const inner = await new ExEF(E2EE_KEY).decrypt(output);
            expect(inner.toString("hex")).toBe(SAMPLE_V4_EMPTY.toString("hex"));
        });
    });
});
