import { Capacitor } from "@capacitor/core";
import { Directory, Filesystem } from "@capacitor/filesystem";
import writeBlob from "capacitor-blob-writer";
import * as Comlink from "comlink";

import type { DecryptedHead, DecryptionProcessor } from "@lib/workers/decrypt-stream";

import { downloadFile } from "@api/files";

import { AuthProvider } from "@components/auth/context";

export { DecryptedHead }; // Needed as a return type by `downloadAndDecryptHead()`

/** For non-web platforms, files are saved to this folder under the device's documents directory */
const NON_WEB_DOWNLOAD_FOLDER = "Excalibur";

/**
 * Thrown when a download is cancelled through its abort signal.
 */
export class DownloadCancelledError extends Error {
    constructor() {
        super("Cancelled");
        this.name = "DownloadCancelledError";
    }
}

/**
 * Thrown when a file could not be fetched or decrypted. The message is suitable to show the user.
 */
export class DownloadError extends Error {
    constructor(message: string, options?: ErrorOptions) {
        super(message, options);
        this.name = "DownloadError";
    }
}

/**
 * Callbacks for following a download.
 */
export interface DownloadCallbacks {
    /**
     * Callback for when the decryption worker starts
     *
     * @param worker the worker that is decrypting the file
     * @note the worker is terminated once decryption ends. Terminating the worker earlier stops the
     *      decryption
     */
    onDecryptStart?: (worker: Worker) => void;
    /**
     * Callback for the decryption progress
     *
     * @param progress the progress of the decryption
     */
    onProgress?: (progress: number) => void;
}

/**
 * @param signal the abort signal to check
 * @throws {DownloadCancelledError} if the given signal was aborted
 */
function throwIfCancelled(signal?: AbortSignal) {
    if (signal?.aborted) {
        throw new DownloadCancelledError();
    }
}

/**
 * Downloads a file and runs a decryption task on its data stream in a worker.
 *
 * @param auth the current authentication provider
 * @param fileID the ID of the file to download
 * @param signal an abort signal to cancel the download
 * @param task the decryption task. It receives the worker's processor, the (transferable) data
 *      stream, the vault key, the E2EE key (or `null`), and the file size reported by the server
 * @param options extra options
 * @param options.onWorker called with the worker once it is created
 * @param options.stopDownloadAfter whether to abort the request once the task finishes, even if
 *      the data stream has not been fully read
 * @returns a promise which resolves to the result of the task
 * @throws {DownloadCancelledError} if the signal is aborted
 * @throws {DownloadError} if the file could not be fetched or decrypted
 */
async function runDecryption<T>(
    auth: AuthProvider,
    fileID: string,
    signal: AbortSignal | undefined,
    task: (
        processor: Comlink.Remote<DecryptionProcessor>,
        dataStream: ReadableStream<Uint8Array>,
        vaultKey: Buffer,
        e2eeKey: Buffer | null,
        fileSize: number,
    ) => Promise<T>,
    options: { onWorker?: (worker: Worker) => void; stopDownloadAfter?: boolean } = {},
): Promise<T> {
    // Our own controller can stop the download early
    const controller = new AbortController();
    const requestSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;

    // Send request for file
    const response = await downloadFile(auth, fileID, options.stopDownloadAfter ? requestSignal : signal);
    throwIfCancelled(signal);
    if (!response.success) {
        throw new DownloadError(`Failed to get file: ${response.error}`);
    }

    // Create worker that handles the decryption in a stream
    const worker = new Worker(new URL("@lib/workers/decrypt-stream", import.meta.url), { type: "module" });
    const processor = Comlink.wrap<DecryptionProcessor>(worker);
    options.onWorker?.(worker);

    // Stop waiting when the signal is aborted
    let onAbort: (() => void) | undefined;
    const aborted = new Promise<never>((_resolve, reject) => {
        onAbort = () => reject(new DownloadCancelledError());
        signal?.addEventListener("abort", onAbort, { once: true });
    });

    try {
        return await Promise.race([
            task(
                processor,
                // `transfer()` moves datastream ownership to the worker instead of trying to clone it
                Comlink.transfer(response.dataStream!, [response.dataStream!]),
                auth.vaultInfo!.key,
                response.e2ee ? auth.authInfo!.key! : null,
                response.fileSize!,
            ),
            aborted, // If reached here, that means that the original stream errored
        ]);
    } catch (e) {
        throwIfCancelled(signal);
        if (e instanceof DownloadCancelledError) throw e;

        const err = e as Error;
        if (err.message.includes("header MAC")) {
            throw new DownloadError("Failed to decrypt file: vault key may be incorrect", { cause: e });
        }
        throw new DownloadError(`Failed to decrypt file: ${err.message}`, { cause: e });
    } finally {
        // Free up resources
        signal?.removeEventListener("abort", onAbort!);
        worker.terminate();
        if (options.stopDownloadAfter) {
            controller.abort();
        }
    }
}

/**
 * Downloads and decrypts only the start of a file, then stops the download.
 *
 * The data is authenticated while it is decrypted, so a returned blob has been fully verified.
 *
 * @param auth the current authentication provider
 * @param fileID the ID of the file to download
 * @param maxBytes the maximum number of plaintext bytes to return
 * @param signal an abort signal to cancel the download
 * @returns a promise which resolves to the decrypted head of the file; see {@link DecryptedHead}
 * @throws {DownloadCancelledError} if the signal is aborted
 * @throws {DownloadError} if the file could not be fetched or decrypted
 */
export async function downloadAndDecryptHead(
    auth: AuthProvider,
    fileID: string,
    maxBytes: number,
    signal?: AbortSignal,
): Promise<DecryptedHead> {
    return runDecryption(
        auth,
        fileID,
        signal,
        (processor, dataStream, vaultKey, e2eeKey) =>
            processor.processStreamHead(dataStream, vaultKey, e2eeKey, maxBytes),
        { stopDownloadAfter: true },
    );
}

/**
 * Downloads a file and decrypts it in a worker.
 *
 * The data is authenticated while it is decrypted, so a returned blob has been fully verified.
 *
 * @param auth the current authentication provider
 * @param fileID the ID of the file to download
 * @param signal an abort signal to cancel the download
 * @param callbacks optional callbacks for following the download
 * @returns a promise which resolves to the decrypted file data
 * @throws {DownloadCancelledError} if the signal is aborted
 * @throws {DownloadError} if the file could not be fetched or decrypted
 */
export async function downloadAndDecrypt(
    auth: AuthProvider,
    fileID: string,
    signal?: AbortSignal,
    callbacks: DownloadCallbacks = {},
): Promise<Blob> {
    return runDecryption(
        auth,
        fileID,
        signal,
        (processor, dataStream, vaultKey, e2eeKey, fileSize) =>
            processor.processStream(
                dataStream,
                vaultKey,
                e2eeKey,
                fileSize,
                // `proxy()` ensures the callback function works across threads
                Comlink.proxy((progress: number) => {
                    if (!signal?.aborted) {
                        callbacks.onProgress?.(progress);
                    }
                }),
            ),
        { onWorker: callbacks.onDecryptStart },
    );
}

/**
 * Checks whether a file of the given name was already saved to the device.
 *
 * @param fileName the name of the file
 * @returns a promise which resolves to whether the file exists
 * @note on web, this always returns `false` since it is the browser that handles saving
 */
export async function savedFileExists(fileName: string): Promise<boolean> {
    if (Capacitor.getPlatform() === "web") {
        return false;
    }

    try {
        await Filesystem.stat({
            path: `${NON_WEB_DOWNLOAD_FOLDER}/${fileName}`,
            directory: Directory.Documents,
        });
        return true;
    } catch {
        return false;
    }
}

/**
 * Saves a blob for the user.
 * - On web, the browser downloads it.
 * - On native platforms (e.g., Android), it is written to the {@link NON_WEB_DOWNLOAD_FOLDER}
 *   folder in the documents directory, replacing any file of the same name.
 *
 * @param blob the data to save
 * @param fileName the name to save it under
 * @returns a promise which resolves to where the file went: `"browser"` or `"documents"`
 */
export async function saveBlob(blob: Blob, fileName: string): Promise<"browser" | "documents"> {
    if (Capacitor.getPlatform() === "web") {
        // Create a new anchor element to download the file
        const a = document.createElement("a");
        const url = URL.createObjectURL(blob);
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        setTimeout(function () {
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
        }, 0);
        return "browser";
    }

    // Write file to documents folder
    await writeBlob({
        path: `${NON_WEB_DOWNLOAD_FOLDER}/${fileName}`,
        directory: Directory.Documents,
        blob: blob,
        recursive: true,
        on_fallback(error) {
            console.error(error);
        },
    });
    return "documents";
}
