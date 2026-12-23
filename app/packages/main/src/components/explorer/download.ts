import { Capacitor } from "@capacitor/core";

import { randID } from "@lib/auth/util";
import {
    DownloadCancelledError,
    DownloadError,
    downloadAndDecrypt,
    saveBlob,
    savedFileExists,
} from "@lib/files/download";

import { useAuth } from "@components/auth/context";
import { useExplorerContext } from "@components/explorer/context";
import { useJobsManager } from "@components/explorer/jobs/context";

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
