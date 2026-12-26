import { beforeEach, describe, expect, test, vi } from "vitest";

import ExEF from "@lib/crypto/exef";
import { DownloadCancelledError, DownloadError } from "@lib/files/download";

import { AuthProvider } from "@components/auth/context";

import { EncryptedRangeReader, StreamingUnsupported } from "./range-reader";

const { downloadFile } = vi.hoisted(() => ({ downloadFile: vi.fn() }));
vi.mock("@api/files", () => ({ downloadFile }));

const VAULT_KEY = Buffer.alloc(16, 1);
const E2EE_KEY = Buffer.alloc(16, 2);
const AUTH = { authInfo: { key: E2EE_KEY }, vaultInfo: { key: VAULT_KEY } } as unknown as AuthProvider;

/** Chunk size exponent for test files: 64-byte chunks, so small files span many chunks */
const EXPONENT = 6;
const CHUNK = 2 ** EXPONENT;

/** A plaintext spanning many chunks, with distinct bytes at each offset */
const PLAINTEXT = Buffer.from(Array.from({ length: 1000 }, (_, i) => (i * 7) % 256));

interface ServerOptions {
    /** Whether responses are wrapped in the E2EE layer */
    e2ee?: boolean;
    /** Whether the server ignores `Range` and sends the whole file */
    ignoreRange?: boolean;
    /** ExEF version of the stored file */
    version?: 3 | 4;
}

/** Ranges requested from the fake server, as `[start, end]` pairs */
let requests: [number, number][];

/**
 * Stores an encrypted file on the fake server.
 *
 * @returns the stored, vault-encrypted bytes
 */
async function serve(plaintext: Buffer, options: ServerOptions = {}): Promise<Buffer> {
    const { e2ee = true, ignoreRange = false, version = 4 } = options;
    const stored = await new ExEF(VAULT_KEY, { version, exponent: EXPONENT }).encrypt(plaintext);

    downloadFile.mockImplementation(
        async (_auth, _id, signal?: AbortSignal, range?: { start: number; end: number }) => {
            if (signal?.aborted) return { success: false, error: "Request timeout" };

            let body = stored;
            if (range && !ignoreRange) {
                requests.push([range.start, range.end]);
                body = stored.subarray(range.start, range.end + 1);
            }
            if (e2ee) {
                body = await new ExEF(E2EE_KEY).encrypt(body);
            }
            return {
                success: true,
                fileSize: body.length,
                e2ee,
                partial: !!range && !ignoreRange,
                dataStream: new Response(body as unknown as Blob).body,
            };
        },
    );
    return stored;
}

/** Reads a whole stream into a buffer */
async function readAll(stream: ReadableStream<Uint8Array>): Promise<Buffer> {
    return Buffer.from(await new Response(stream).arrayBuffer());
}

beforeEach(() => {
    vi.resetAllMocks();
    requests = [];
});

describe("EncryptedRangeReader", () => {
    describe.each([
        ["with E2EE", true],
        ["without E2EE", false],
    ])("%s", (_, e2ee) => {
        test("reports the plaintext size", async () => {
            const stored = await serve(PLAINTEXT, { e2ee });
            const reader = await EncryptedRangeReader.open(AUTH, "id", stored.length);
            expect(reader.size).toBe(PLAINTEXT.length);
        });

        test.each([
            ["the whole file", 0, 999],
            ["the first byte", 0, 0],
            ["bytes within the first chunk", 3, 40],
            ["bytes across the first chunk boundary", 50, 60], // Chunk 0 holds plaintext 0-55
            ["exactly one middle chunk", 56 + CHUNK * 3, 56 + CHUNK * 4 - 1],
            ["bytes across several chunks", 100, 700],
            ["the last byte", 999, 999],
            ["the end of the file, past its end", 990, 5000],
        ])("reads %s", async (_, start, end) => {
            await serve(PLAINTEXT, { e2ee });
            const reader = await EncryptedRangeReader.open(AUTH, "id");
            const data = await readAll(reader.read(start, end));
            expect(data.equals(PLAINTEXT.subarray(start, end + 1))).toBe(true);
        });
    });

    test("reads an empty file", async () => {
        const stored = await serve(Buffer.alloc(0));
        const reader = await EncryptedRangeReader.open(AUTH, "id", stored.length);
        expect(reader.size).toBe(0);
        expect((await readAll(reader.read(0, 100))).length).toBe(0);
    });

    test("fetches only the chunks it needs", async () => {
        await serve(PLAINTEXT);
        const reader = await EncryptedRangeReader.open(AUTH, "id");
        requests = [];

        // Plaintext 900 is at padded offset 908, i.e. chunk 14 (the last of 16 chunks is 15)
        await readAll(reader.read(900, 910));
        expect(requests).toEqual([[56 + 14 * (CHUNK + 16), 56 + 14 * (CHUNK + 16) + CHUNK + 16 - 1]]);
    });

    test("serves repeated reads from the cache", async () => {
        await serve(PLAINTEXT);
        const reader = await EncryptedRangeReader.open(AUTH, "id");
        await readAll(reader.read(100, 300));
        requests = [];

        await readAll(reader.read(150, 250));
        expect(requests).toEqual([]);
    });

    test("fetches only the missing chunks of a partly cached range", async () => {
        await serve(PLAINTEXT);
        const reader = await EncryptedRangeReader.open(AUTH, "id"); // Caches chunk 0
        await readAll(reader.read(200, 250)); // Chunks 3 and 4
        requests = [];

        await readAll(reader.read(0, 400)); // Chunks 0 to 6
        const stride = CHUNK + 16;
        expect(requests).toEqual([
            [56 + 1 * stride, 56 + 3 * stride - 1], // Chunks 1 and 2
            [56 + 5 * stride, 56 + 7 * stride - 1], // Chunks 5 and 6
        ]);
    });

    test("refuses legacy ExEF v3 files", async () => {
        await serve(PLAINTEXT, { version: 3 });
        const promise = EncryptedRangeReader.open(AUTH, "id");
        await expect(promise).rejects.toBeInstanceOf(StreamingUnsupported);
        await expect(promise).rejects.toMatchObject({ reason: "exef-v3" });
    });

    test("refuses servers that ignore ranges", async () => {
        await serve(PLAINTEXT, { ignoreRange: true });
        await expect(EncryptedRangeReader.open(AUTH, "id")).rejects.toMatchObject({ reason: "no-range" });
    });

    test("refuses a file whose size does not match its listing", async () => {
        const stored = await serve(PLAINTEXT);
        for (const size of [PLAINTEXT.length, stored.length - 1, stored.length + 1]) {
            await expect(EncryptedRangeReader.open(AUTH, "id", size)).rejects.toMatchObject({
                reason: "size-mismatch",
            });
        }
    });

    test("fails to open a file with a tampered header", async () => {
        const stored = await serve(PLAINTEXT, { e2ee: false });
        stored[20] ^= 0x01; // Inside the salt
        await expect(EncryptedRangeReader.open(AUTH, "id")).rejects.toBeInstanceOf(DownloadError);
    });

    test("fails to read a tampered chunk", async () => {
        const stored = await serve(PLAINTEXT, { e2ee: false });
        const reader = await EncryptedRangeReader.open(AUTH, "id");
        stored[56 + 5 * (CHUNK + 16) + 10] ^= 0x01; // Inside chunk 5

        await expect(readAll(reader.read(0, 999))).rejects.toThrow("chunk authentication failed");
    });

    test("reports a failed request", async () => {
        downloadFile.mockResolvedValue({ success: false, error: "Item not found or is not a file" });
        await expect(EncryptedRangeReader.open(AUTH, "id")).rejects.toThrow(
            "Failed to get file: Item not found or is not a file",
        );
    });

    test("is cancelled by its signal", async () => {
        await serve(PLAINTEXT);
        const controller = new AbortController();
        controller.abort();
        await expect(EncryptedRangeReader.open(AUTH, "id", undefined, controller.signal)).rejects.toBeInstanceOf(
            DownloadCancelledError,
        );
    });

    test("aborts its request when the stream is cancelled", async () => {
        await serve(PLAINTEXT);
        const reader = await EncryptedRangeReader.open(AUTH, "id");

        let requestSignal: AbortSignal | undefined;
        downloadFile.mockImplementation((_auth, _id, signal: AbortSignal) => {
            requestSignal = signal;
            return new Promise(() => {}); // Never answers
        });

        const stream = reader.read(500, 999);
        const streamReader = stream.getReader();
        void streamReader.read();
        await vi.waitFor(() => expect(requestSignal).toBeDefined());
        expect(requestSignal!.aborted).toBe(false);

        await streamReader.cancel();
        expect(requestSignal!.aborted).toBe(true);
    });

    test("reads in windows as the stream is pulled", async () => {
        const big = Buffer.alloc(3 * 1024 * 1024, 7); // Larger than the 1 MiB fetch window
        await serve(big, { e2ee: false });
        const reader = await EncryptedRangeReader.open(AUTH, "id");
        requests = [];

        const data = await readAll(reader.read(0, big.length - 1));
        expect(data.equals(big)).toBe(true);
        expect(requests.length).toBeGreaterThanOrEqual(3);
        for (const [start, end] of requests) {
            expect(end - start + 1).toBeLessThanOrEqual(1024 * 1024 + ((1024 * 1024) / CHUNK) * 16);
        }
    }, 30_000); // Many tiny chunks are slow to load
});
