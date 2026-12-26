import ExEF, { identifyVersion } from "@lib/crypto/exef";
import { HEADER_SIZE, Header, LENGTH_PREFIX_SIZE, TAG_SIZE, decryptChunk, deriveCryptoKey } from "@lib/crypto/exef/v4";
import { DownloadCancelledError, DownloadError } from "@lib/files/download";
import { readUInt64BE } from "@lib/util";

import { downloadFile } from "@api/files";

import { AuthProvider } from "@components/auth/context";

/** Aim to fetch about this many bytes per request (rounded to whole chunks; at least one chunk) */
const FETCH_WINDOW_BYTES = 1024 * 1024; // 1 MiB; TODO: Make this a setting?

/** Maximum number of decrypted bytes kept in the chunk cache (at least two chunks are kept) */
const CACHE_MAX_BYTES = 8 * 1024 * 1024; // 8 MiB; TODO: Make this a setting

/** Reasons why a file could not be streamed */
export type StreamingUnsupportedReason = "exef-v3" | "no-range" | "no-transport" | "size-mismatch";

/** Why streaming is unavailable, as shown to the user */
export const STREAMING_UNAVAILABLE_MESSAGES: Record<StreamingUnsupportedReason, string> = {
    "exef-v3": "Streaming unavailable: this file uses the legacy ExEF v3 format, which doesn't support streaming.",
    "no-range": "Streaming unavailable: the server didn't accept partial (Range) requests.",
    "no-transport": "Streaming unavailable: this platform doesn't support streaming (Service Worker unavailable).",
    "size-mismatch": "Streaming unavailable: the file's encrypted header doesn't match its listed size.",
};

/**
 * Thrown when a file cannot be streamed, so the caller should fall back to a full download.
 */
export class StreamingUnsupported extends Error {
    readonly reason: StreamingUnsupportedReason;

    constructor(reason: StreamingUnsupportedReason, message?: string) {
        super(message ?? `Streaming unsupported: ${reason}`);
        this.name = "StreamingUnsupported";
        this.reason = reason;
    }
}

/**
 * Fetches a byte range of the stored file, removing the E2EE layer.
 *
 * @param auth the current authentication provider
 * @param fileID the ID of the file
 * @param start the offset of the first byte
 * @param end the offset of the last byte, inclusive
 * @param signal an abort signal to cancel the request
 * @returns a promise which resolves to the bytes
 * @throws {StreamingUnsupported} if the server ignored the range
 * @throws {DownloadCancelledError} if the signal is aborted
 * @throws {DownloadError} if the bytes could not be fetched or decrypted
 */
async function fetchStoredRange(
    auth: AuthProvider,
    fileID: string,
    start: number,
    end: number,
    signal?: AbortSignal,
): Promise<Buffer> {
    const response = await downloadFile(auth, fileID, signal, { start, end });
    if (signal?.aborted) {
        throw new DownloadCancelledError();
    }
    if (!response.success) {
        throw new DownloadError(`Failed to get file: ${response.error}`);
    }
    if (!response.partial) {
        await response.dataStream?.cancel();
        throw new StreamingUnsupported("no-range");
    }

    let data: Buffer;
    try {
        data = Buffer.from(await new Response(response.dataStream).arrayBuffer());
        if (response.e2ee) {
            data = await new ExEF(auth.authInfo!.key!).decrypt(data);
        }
    } catch (e) {
        if (signal?.aborted) throw new DownloadCancelledError();
        throw new DownloadError(`Failed to get file: ${(e as Error).message}`, { cause: e });
    }

    if (data.length !== end - start + 1) {
        throw new DownloadError(`Failed to get file: expected ${end - start + 1} bytes, got ${data.length}`);
    }
    return data;
}

/**
 * Reads arbitrary byte ranges of a vault-encrypted ExEF v4 file's plaintext, fetching and
 * decrypting only the chunks that hold them.
 */
export class EncryptedRangeReader {
    private readonly _auth: AuthProvider;
    private readonly _fileID: string;
    private readonly _header: Header;
    private readonly _headerBytes: Buffer;
    private readonly _cryptoKey: Buffer;

    /** Decrypted chunks by index */
    private readonly _lruCache = new Map<number, Buffer>();
    private _cacheBytes = 0;
    private _ptSize = 0;

    /**
     * Creates a new encrypted range reader.
     *
     * @param auth the authentication provider
     * @param fileID the ID of the file to read from
     * @param header the file header
     * @param headerBytes the raw header bytes
     * @param cryptoKey the crypto key
     */
    private constructor(auth: AuthProvider, fileID: string, header: Header, headerBytes: Buffer, cryptoKey: Buffer) {
        this._auth = auth;
        this._fileID = fileID;
        this._header = header;
        this._headerBytes = headerBytes;
        this._cryptoKey = cryptoKey;
    }

    // Static methods
    /**
     * Opens a file for reading ranges.
     *
     * @param auth the current authentication provider
     * @param fileID the ID of the file to read from
     * @param encryptedSize the encrypted size of the file, if known
     * @param signal an abort signal to cancel opening
     * @returns a promise which resolves to the reader
     * @throws {StreamingUnsupported} if the file or server does not support streaming
     * @throws {DownloadCancelledError} if the signal is aborted
     * @throws {DownloadError} if the file could not be fetched or decrypted
     */
    static async open(
        auth: AuthProvider,
        fileID: string,
        encryptedSize?: number,
        signal?: AbortSignal,
    ): Promise<EncryptedRangeReader> {
        // Read the header
        const headerBytes = await fetchStoredRange(auth, fileID, 0, HEADER_SIZE - 1, signal);

        // Refuse to operate on ExEF v3 files
        if (identifyVersion(headerBytes) === 3) {
            throw new StreamingUnsupported("exef-v3");
        }

        // Try to parse the header
        let header: Header;
        try {
            header = Header.fromBuffer(headerBytes);
        } catch (e) {
            throw new DownloadError(`Failed to decrypt file: ${(e as Error).message}`, { cause: e });
        }

        const supposedEncryptedSize = HEADER_SIZE + header.bodySize;
        if (encryptedSize !== undefined && supposedEncryptedSize !== encryptedSize) {
            throw new StreamingUnsupported(
                "size-mismatch",
                `The header describes ${supposedEncryptedSize} stored bytes, but the file is listed with ${encryptedSize}`,
            );
        }

        // Create the reader
        const cryptoKey = deriveCryptoKey(auth.vaultInfo!.key, header.salt, header.cipherID, header.keySize);
        const reader = new EncryptedRangeReader(auth, fileID, header, headerBytes, cryptoKey);

        // Read the first chunk to get the (now authenticated) header, containing the plaintext size
        const chunk0 = (await reader._getChunks(0, 0, signal))[0];
        reader._ptSize = readUInt64BE(chunk0, 0);
        return reader;
    }

    // Properties
    /** The size of the plaintext, in bytes */
    get size(): number {
        return this._ptSize;
    }

    // Private methods
    /**
     * Fetches and decrypts chunks.
     *
     * @param first the index of the first chunk
     * @param last the index of the last chunk, inclusive
     * @param signal an abort signal to cancel fetching
     * @returns a promise which resolves to the decrypted chunks, in order
     */
    private async _fetchChunks(first: number, last: number, signal?: AbortSignal): Promise<Buffer[]> {
        const header = this._header;
        const stride = header.chunkSize + TAG_SIZE; // Num chars between chunks

        const startOffset = HEADER_SIZE + first * stride;
        const endOffset = HEADER_SIZE + last * stride + header.computeChunkPlaintextSize(last) + TAG_SIZE - 1;

        const data = await fetchStoredRange(this._auth, this._fileID, startOffset, endOffset, signal);

        const chunks: Buffer[] = [];
        let offset = 0;
        for (let index = first; index <= last; index++) {
            const length = header.computeChunkPlaintextSize(index) + TAG_SIZE;
            const isFinal = index === header.chunkCount - 1;
            try {
                chunks.push(
                    await decryptChunk(
                        this._cryptoKey,
                        this._headerBytes,
                        index,
                        isFinal,
                        data.subarray(offset, offset + length),
                    ),
                );
            } catch (e) {
                throw new DownloadError(`Failed to decrypt file: ${(e as Error).message}`, { cause: e });
            }
            offset += length;
        }
        return chunks;
    }

    /**
     * Stores a chunk in the cache.
     *
     * The chunk will be marked as the most recently used, while the least recently used chunk(s)
     * will be evicted if the cache is too big.
     *
     * @param index the chunk's index
     * @param chunk the decrypted chunk
     */
    private _remember(index: number, chunk: Buffer) {
        const existing = this._lruCache.get(index);
        if (existing) {
            this._lruCache.delete(index);
            this._cacheBytes -= existing.length;
        }
        this._lruCache.set(index, chunk);
        this._cacheBytes += chunk.length;

        while (this._cacheBytes > CACHE_MAX_BYTES && this._lruCache.size > 2) {
            const [oldestIndex, oldest] = this._lruCache.entries().next().value!;
            this._lruCache.delete(oldestIndex);
            this._cacheBytes -= oldest.length;
        }
    }

    /**
     * Gets the decrypted chunks from the cache wherever possible and fetching from the server otherwise.
     *
     * @param first the index of the first chunk
     * @param last the index of the last chunk
     * @param signal an abort signal to cancel fetching
     * @returns a promise which resolves to the decrypted chunks, in order
     */
    private async _getChunks(first: number, last: number, signal?: AbortSignal): Promise<Buffer[]> {
        const result: Buffer[] = [];
        let index = first;
        while (index <= last) {
            const cached = this._lruCache.get(index);
            if (cached) {
                this._remember(index, cached); // Refresh its LRU position
                result.push(cached);
                index++;
                continue;
            }

            // Fetch the whole run of missing chunks in one request
            let runEnd = index;
            while (runEnd < last && !this._lruCache.has(runEnd + 1)) {
                runEnd++;
            }

            const fetched = await this._fetchChunks(index, runEnd, signal);
            fetched.forEach((chunk, i) => this._remember(index + i, chunk));
            result.push(...fetched);

            index = runEnd + 1;
        }

        return result;
    }

    // Public methods
    /**
     * Reads a range of the plaintext as a stream.
     *
     * Data is fetched lazily as the stream is read, one window at a time. Cancelling the stream
     * will stop any fetch that is in progress.
     *
     * @param start the offset of the first byte to read
     * @param end the offset of the last byte to read (inclusive), limited to the file size
     * @param signal an abort signal to stop reading
     * @returns a stream of the plaintext bytes
     */
    read(start: number, end: number, signal?: AbortSignal): ReadableStream<Uint8Array> {
        const last = Math.min(end, this.size - 1);

        const controller = new AbortController();
        const combined = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;

        const chunkSize = this._header.chunkSize;
        const chunksPerWindow = Math.max(1, Math.floor(FETCH_WINDOW_BYTES / chunkSize));

        let position = start;
        return new ReadableStream<Uint8Array>({
            pull: async (streamController) => {
                if (position > last) {
                    streamController.close();
                    return;
                }

                // Pre-encryption plaintext leads with length prefix, so must add it
                const firstChunkIdx = Math.floor((position + LENGTH_PREFIX_SIZE) / chunkSize);
                const lastChunkIdx = Math.min(
                    Math.floor((last + LENGTH_PREFIX_SIZE) / chunkSize),
                    firstChunkIdx + chunksPerWindow - 1,
                );

                try {
                    const chunks = await this._getChunks(firstChunkIdx, lastChunkIdx, combined);

                    const windowStart = firstChunkIdx * chunkSize - LENGTH_PREFIX_SIZE; // Within original plaintext
                    const window = Buffer.concat(chunks);
                    const from = position - windowStart;
                    const to = Math.min(last - windowStart + 1, window.length);
                    streamController.enqueue(new Uint8Array(window.subarray(from, to)));
                    position = windowStart + to;
                } catch (e) {
                    streamController.error(e);
                    return;
                }

                if (position > last) {
                    streamController.close();
                }
            },
            cancel: () => controller.abort(),
        });
    }
}
