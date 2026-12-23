import { Capacitor } from "@capacitor/core";

import { randID } from "@lib/auth/util";
import { LARGE_DOWNLOAD_SIZE } from "@lib/consts";
import {
    DownloadCancelledError,
    DownloadError,
    downloadAndDecrypt,
    saveBlob,
    savedFileExists,
} from "@lib/files/download";
import { Directory, File } from "@lib/files/structures";
import { downloadAsZip } from "@lib/files/zip-download";
import { assignZipPaths, sanitizeSegment } from "@lib/files/zip-names";
import { bytesToHumanReadable, pluralise, splitPath } from "@lib/util";
import { timestampToDateString } from "@lib/util/date";

import { useAuth } from "@components/auth/context";
import { useExplorerContext } from "@components/explorer/context";
import { useJobsManager } from "@components/explorer/jobs/context";
import { useVaultIndex } from "@components/files/context";
import { useSettings } from "@components/settings/context";

const DEFAULT_ARCHIVE_NAME = "Excalibur";

/**
 * Specifies the toast messages to show when the item(s) have been downloaded.
 */
const SAVED_MESSAGES = {
    browser: "File downloaded",
    documents: "File saved to the documents folder",
};

/**
 * @returns a function which downloads one file, as a job that can be cancelled
 */
export function useFileDownload(): (fileID: string, fileName: string, onComplete?: () => void) => Promise<void> {
    // Contexts
    const auth = useAuth();
    const jobsManager = useJobsManager();
    const explorerContext = useExplorerContext();

    return async (fileID: string, fileName: string, onComplete?: () => void) => {
        /**
         * Handles the file download process.
         */
        async function _handleDownload() {
            // Create new job
            const jobID = randID();
            const controller = new AbortController();
            const signal = controller.signal;

            jobsManager.addJob(jobID, {
                direction: "download",
                name: fileName,
                description: "Downloading...",
                progress: null,
                controller: controller,
            });

            if (Capacitor.getPlatform() === "web") {
                await explorerContext.presentSnackbar("Downloading...");
            }
            console.debug(`Created new job for '${fileName}' with id '${jobID}'`);

            try {
                // Download and decrypt the file, updating the progress as it goes
                const fileDataBlob = await downloadAndDecrypt(auth, fileID, signal, {
                    onDecryptStart: (worker) => jobsManager.updateJob(jobID, "Decrypting...", 0, worker),
                    onProgress: (progress) => jobsManager.updateProgress(jobID, progress),
                });

                if (signal.aborted) throw new DownloadCancelledError();

                // Save file
                jobsManager.updateJob(jobID, "Saving...", null); // Must specify null to reset progress
                console.debug(`Saving file ${fileName}...`);
                try {
                    const savedTo = await saveBlob(fileDataBlob, fileName);
                    onComplete?.();
                    await explorerContext.presentSnackbar(SAVED_MESSAGES[savedTo], "success");
                } catch (e) {
                    await explorerContext.presentSnackbar(`Failed to save file: ${(e as Error).message}`, "danger");
                }
            } catch (e) {
                const err = e as Error;
                if (err instanceof DownloadCancelledError || err.name === "AbortError") {
                    console.debug(`Job '${jobID}' (download) cancelled`);
                    return;
                }
                if (err instanceof DownloadError) {
                    await explorerContext.presentSnackbar(err.message, "danger");
                }
                console.error(err);
                jobsManager.updateJob(jobID, "Failed", false);
                return;
            }

            jobsManager.updateJob(jobID, "Complete", true);
        }

        // If on mobile, check if the file already exists
        if (await savedFileExists(fileName)) {
            await explorerContext.presentAlert({
                header: "File already exists",
                message: "Do you want to override the existing file?",
                buttons: [
                    {
                        text: "No",
                        role: "cancel",
                        handler: () => {
                            /* async */ explorerContext.presentSnackbar("Download cancelled", "warning");
                        },
                    },
                    {
                        text: "Yes",
                        role: "confirm",
                        handler: () => {
                            /* async */ _handleDownload();
                            /* async */ explorerContext.dismissAlert();
                        },
                    },
                ],
            });
            return;
        }

        /* async */ _handleDownload();
    };
}

/**
 * @returns a function which downloads items of the current folder, including the contents of
 *      folders
 * @note a single file is downloaded as it is. Multiple items are bundled as a zip archive
 */
export function useSelectionDownload(): (items: (File | Directory)[], onComplete: () => void) => Promise<void> {
    // Contexts
    const auth = useAuth();
    const settings = useSettings();
    const vaultIndex = useVaultIndex();
    const jobsManager = useJobsManager();
    const explorerContext = useExplorerContext();

    // Hooks
    const downloadFile = useFileDownload();

    /**
     * @param header the header of the confirmation prompt
     * @param message the message of the confirmation prompt
     * @returns a promise which resolves to whether the user agreed
     */
    function _confirm(header: string, message: string): Promise<boolean> {
        return new Promise((resolve) => {
            explorerContext.presentAlert({
                header,
                message,
                buttons: [
                    { text: "Cancel", role: "cancel" },
                    { text: "Continue", role: "confirm" },
                ],
                onDidDismiss: (event) => resolve(event.detail.role === "confirm"),
            });
        });
    }

    return async (items: (File | Directory)[], onComplete: () => void) => {
        if (items.length === 1 && items[0].type === "file") {
            // Single file: just download it
            await downloadFile(items[0].id, items[0].name, onComplete);
            return;
        }

        // Find everything that goes into the archive
        explorerContext.updateBlocking(true, "Preparing download...");
        const response = await vaultIndex.getDescendants(items.map((item) => item.id));
        explorerContext.updateBlocking(false);
        if (!response.success || response.tree!.missing) {
            const error = response.error ?? "Item not found";
            await explorerContext.presentSnackbar(`Failed to download items: ${error}`, "danger");
            return;
        }

        const { files, rejected } = assignZipPaths(response.tree!.entries);
        const skipped = response.tree!.unreadable + rejected;
        const skippedNote = `${pluralise(skipped, "item")} with unusable names`;
        if (files.length === 0) {
            await explorerContext.presentSnackbar(`Nothing to download: found ${skippedNote}`, "danger");
            return;
        }

        let baseName: string;
        if (items.length === 1) {
            baseName = sanitizeSegment(items[0].name) ?? DEFAULT_ARCHIVE_NAME;
        } else {
            const folderName = sanitizeSegment(splitPath(explorerContext.path).pop() ?? "");
            const timestamp = timestampToDateString(Date.now() / 1000)
                .replace(/[-:]/g, "") // No need colons or hyphens...
                .replace(" ", "-"); // ...or spaces, for that matter
            baseName = `${folderName ?? DEFAULT_ARCHIVE_NAME}-${timestamp}`;
        }
        const archiveName = `${baseName}.zip`;

        const totalSize = files.reduce((sum, { entry }) => sum + entry.size, 0);
        if (totalSize > LARGE_DOWNLOAD_SIZE) {
            const size = bytesToHumanReadable(totalSize, settings.fileSizeUnits);
            const message = `This download is ${size}, which may be too large for some devices with small memory. Continue?`;
            if (!(await _confirm("Large download", message))) return;
        }
        if (await savedFileExists(archiveName)) {
            const message = `Do you want to override the existing file '${archiveName}'?`;
            if (!(await _confirm("File already exists", message))) return;
        }

        // Download everything as a single job
        const jobID = randID();
        const controller = new AbortController();
        jobsManager.addJob(jobID, {
            direction: "download",
            name: archiveName,
            description: "Downloading...",
            progress: null,
            controller: controller,
        });

        try {
            const savedTo = await downloadAsZip(auth, files, archiveName, {
                signal: controller.signal,
                onProgress: (progress) => jobsManager.updateProgress(jobID, progress),
                onSaving: () => jobsManager.updateJob(jobID, "Saving...", null),
            });
            jobsManager.updateJob(jobID, "Complete", true);
            onComplete();
            if (skipped > 0) {
                await explorerContext.presentSnackbar(
                    `${SAVED_MESSAGES[savedTo]}, leaving out ${skippedNote}`,
                    "warning",
                );
            } else {
                await explorerContext.presentSnackbar(SAVED_MESSAGES[savedTo], "success");
            }
        } catch (e) {
            if (e instanceof DownloadCancelledError) return;
            console.error(e);
            jobsManager.updateJob(jobID, "Failed", false);
            const message = e instanceof DownloadError ? e.message : "Failed to download items";
            await explorerContext.presentSnackbar(message, "danger");
        }
    };
}
