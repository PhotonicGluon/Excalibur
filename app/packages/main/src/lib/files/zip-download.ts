import { downloadZip } from "client-zip";

import { DownloadCancelledError, DownloadError, downloadAndDecrypt, saveBlob } from "@lib/files/download";
import { TreeEntry } from "@lib/files/vault-index";
import { runPool } from "@lib/util/pool";

import { AuthProvider } from "@components/auth/context";

/** Maximum number of zip items that are downloaded at the same time */
export const ZIP_DOWNLOAD_CONCURRENCY = 3;

export interface ZipItem {
    entry: TreeEntry;
    /** Path inside the archive, which ends in `/` for folders */
    arcpath: string;
}

export interface ZipJob {
    /** Cancels the download when aborted */
    signal: AbortSignal;
    /** Optional callback to report progress as the migration proceeds */
    onProgress?: (progress: number) => void;
    /** Optional callback when the archive is complete and is about to be saved */
    onSaving?: () => void;
}

/**
 * Downloads and decrypts files, then saves them together as a zip archive that has been built in
 * memory.
 *
 * @param auth the current authentication provider
 * @param items the contents of the archive
 * @param archiveName the name to save the archive under
 * @param job how the download is cancelled and followed
 * @returns a promise which resolves to where the archive went
 * @throws {DownloadCancelledError} if the job is cancelled
 * @throws {DownloadError} if a file could not be fetched or decrypted, or the archive could not be
 *      saved
 */
export async function downloadAsZip(
    auth: AuthProvider,
    items: ZipItem[],
    archiveName: string,
    job: ZipJob,
): Promise<"browser" | "documents"> {
    function throwIfCancelled() {
        if (job.signal.aborted) {
            throw new DownloadCancelledError();
        }
    }
    throwIfCancelled();

    const controller = new AbortController();
    const onCancel = () => controller.abort();
    job.signal.addEventListener("abort", onCancel, { once: true });

    const total = items.reduce((sum, { entry }) => sum + entry.size, 0);
    const received = new Map<string, number>(); // Map from ID to number of bytes received so far
    let receivedTotal = 0;
    function _onReceive(entry: TreeEntry, fraction: number) {
        const bytes = fraction * entry.size;
        receivedTotal += bytes - (received.get(entry.id) ?? 0);
        received.set(entry.id, bytes);
        if (total > 0) {
            job.onProgress?.(Math.min(receivedTotal / total, 1));
        }
    }

    const blobs = new Map<string, Blob>(); // Map from IDs to item blobs
    let failure: unknown;
    try {
        const files = items.filter(({ entry }) => entry.type === "file");
        await runPool(files, ZIP_DOWNLOAD_CONCURRENCY, async ({ entry }) => {
            if (controller.signal.aborted) return;
            try {
                const blob = await downloadAndDecrypt(auth, entry.id, controller.signal, {
                    onProgress: (fraction) => _onReceive(entry, fraction),
                });
                blobs.set(entry.id, blob);
                _onReceive(entry, 1);
            } catch (e) {
                // Keep the first failure to throw it later
                if (!controller.signal.aborted) {
                    failure = e;
                    controller.abort();
                }
            }
        });
    } finally {
        job.signal.removeEventListener("abort", onCancel);
    }
    throwIfCancelled();
    if (failure !== undefined) {
        throw failure;
    }

    const archive = await downloadZip(
        items.map(({ entry, arcpath }) =>
            entry.type === "file" ? { name: arcpath, input: blobs.get(entry.id)! } : { name: arcpath },
        ),
    ).blob();
    throwIfCancelled();

    job.onSaving?.();
    try {
        return await saveBlob(archive, archiveName);
    } catch (e) {
        throw new DownloadError(`Failed to save file: ${(e as Error).message}`, { cause: e });
    }
}
