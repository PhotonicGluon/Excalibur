import { Buffer } from "buffer";
import { expose } from "comlink";

import ExEF, { MIN_IDENTIFY_BYTES, identifyVersion } from "@lib/crypto/exef";

globalThis.Buffer = Buffer;

/**
 * The decrypted start of a file.
 */
export interface DecryptedHead {
    /** The decrypted bytes */
    data: Uint8Array;
    /** Whether `data` holds the whole file */
    complete: boolean;
    /** Whether the file uses the legacy ExEF v3 format and is too large to decrypt in full */
    legacyTooLarge: boolean;
}

/**
 * Concatenates chunks, keeping at most {@link limit} bytes.
 *
 * @param chunks the chunks to concatenate
 * @param limit the maximum number of bytes to keep
 * @returns the concatenated bytes
 */
function concatChunks(chunks: Uint8Array[], limit: number): Uint8Array {
    const out = new Uint8Array(
        Math.min(
            limit,
            chunks.reduce((n, c) => n + c.length, 0),
        ),
    );
    let offset = 0;
    for (const chunk of chunks) {
        if (offset >= out.length) break;
        const part = chunk.subarray(0, out.length - offset);
        out.set(part, offset);
        offset += part.length;
    }
    return out;
}

const decryptionProcessor = {
    /**
     * Decrypts a doubly-encrypted stream of file data, reports progress in a callback, and returns
     * a decrypted blob.
     *
     * @param eStream the readable stream of doubly-encrypted data
     * @param vaultKey the vault key to use for decryption
     * @param e2eeKey the E2EE key to use for decryption, or `null` if not E2EE encrypted
     * @param fileSize the final, decrypted size of the file
     * @param onProgress a callback function to report progress (a value from 0 to 1)
     * @returns a promise that resolves with the decrypted file data as a Blob
     */
    async processStream(
        eStream: ReadableStream<Uint8Array>,
        vaultKey: Buffer,
        e2eeKey: Buffer | null,
        fileSize: number,
        onProgress: (progress: number) => void,
    ): Promise<Blob> {
        // Form nesting of streams for decryption
        const vStream = e2eeKey ? new ExEF(e2eeKey).decryptStream(eStream) : eStream;
        const stream = new ExEF(vaultKey).decryptStream(vStream);

        // Generate decrypted chunks
        const reader = stream.getReader();
        let offset = 0;
        const chunks: Uint8Array[] = [];
        while (true) {
            const { done, value } = await reader.read();
            if (done) {
                break;
            }

            chunks.push(value);
            offset += value.length;
            onProgress(offset / fileSize);
            console.debug(`Decrypted ${offset} / ${fileSize} (${((offset / fileSize) * 100).toFixed(2)}%)`);
        }

        // Return chunks as a blob
        return new Blob(chunks as BlobPart[]);
    },

    /**
     * Decrypts only the start of a doubly-encrypted stream of file data, with reading stopping once
     * {@link maxBytes} of plaintext have been decrypted.
     *
     * The caller is expected to abort the underlying request (and terminate this worker) after the
     * head of the stream has been decrypted.
     *
     * If the encrypted stream is ExEF v3 and the stream is more than {@link maxBytes} long,
     * `legacyTooLarge` is set instead of any data being returned (since validation of that
     * decrypted data can only be done at the end of the stream). ExEf v4 does not have such
     * limitations.
     *
     * @param eStream the readable stream of doubly-encrypted data
     * @param vaultKey the vault key to use for decryption
     * @param e2eeKey the E2EE key to use for decryption, or `null` if not E2EE encrypted
     * @param maxBytes the maximum number of plaintext bytes to return
     * @returns a promise that resolves with the decrypted head of the file
     */
    async processStreamHead(
        eStream: ReadableStream<Uint8Array>,
        vaultKey: Buffer,
        e2eeKey: Buffer | null,
        maxBytes: number,
    ): Promise<DecryptedHead> {
        const vStream = e2eeKey ? new ExEF(e2eeKey).decryptStream(eStream) : eStream;

        // Peek at the ExEF version of the vault-encrypted stream
        let version: number | null = null;
        let peeked = Buffer.alloc(0);
        const peekStream = vStream.pipeThrough(
            new TransformStream<Uint8Array, Uint8Array>({
                transform(chunk, controller) {
                    if (version === null) {
                        peeked = Buffer.concat([peeked, chunk]);
                        if (peeked.length >= MIN_IDENTIFY_BYTES) {
                            version = identifyVersion(peeked);
                        }
                    }
                    controller.enqueue(chunk);
                },
            }),
        );
        const stream = new ExEF(vaultKey).decryptStream(peekStream);

        const reader = stream.getReader();
        const chunks: Uint8Array[] = [];
        let collected = 0;
        while (true) {
            const { done, value } = await reader.read();
            if (done) {
                return { data: concatChunks(chunks, collected), complete: true, legacyTooLarge: false };
            }

            chunks.push(value);
            collected += value.length;
            if (collected >= maxBytes) {
                if (version === 3) {
                    // ExEF v3 has limitations with streaming decryption
                    return { data: new Uint8Array(0), complete: false, legacyTooLarge: true };
                }
                return { data: concatChunks(chunks, maxBytes), complete: false, legacyTooLarge: false };
            }
        }
    },
};

export type DecryptionProcessor = typeof decryptionProcessor;

// Expose the worker object to the main thread
expose(decryptionProcessor);
