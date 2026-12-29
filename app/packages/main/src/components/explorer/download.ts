import { randID } from "@lib/auth/util";
import { LARGE_DOWNLOAD_SIZE } from "@lib/consts";
import { DownloadCancelledError, DownloadError, savedFileExists } from "@lib/files/download";
import { Directory, File } from "@lib/files/structures";
import { downloadAsZip } from "@lib/files/zip-download";
import { assignZipPaths, sanitizeSegment } from "@lib/files/zip-names";
import { useFileDownload } from "@lib/hooks/file-download";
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
    const { download } = useFileDownload();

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
            await download(items[0], undefined, onComplete);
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
