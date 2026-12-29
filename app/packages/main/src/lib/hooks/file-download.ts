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
 * Minimal description of a file to download.
 */
export interface DownloadableFile {
    /** The server-assigned UUID of the file */
    id: string;
    /** The (decrypted) name of the file */
    name: string;
}

/**
 * React hook that provides a function to download a file and tracks it as a new job.
 *
 * @returns an object with the `download()` function
 */
export function useFileDownload() {
    const auth = useAuth();
    const jobsManager = useJobsManager();
    const explorerContext = useExplorerContext();

    /**
     * Handles the file download process, unless preloaded data is provided.
     *
     * @param file the file to download
     * @param preloaded the pre-decrypted, complete file data. If provided, no fetch happens
     */
    async function handleDownload(file: DownloadableFile, preloaded?: Blob, onComplete?: () => void) {
        // Create new job
        const jobID = randID();
        const controller = new AbortController();
        const signal = controller.signal;

        jobsManager.addJob(jobID, {
            direction: "download",
            name: file.name,
            description: preloaded ? "Saving..." : "Downloading...",
            progress: null,
            controller: controller,
        });

        if (Capacitor.getPlatform() === "web" && !preloaded) {
            await explorerContext.presentSnackbar("Downloading...");
        }
        console.debug(`Created new job for '${file.name}' with id '${jobID}'`);

        try {
            // Download and decrypt the file, updating the progress as it goes
            const fileDataBlob =
                preloaded ??
                (await downloadAndDecrypt(auth, file.id, signal, {
                    onDecryptStart: (worker) => jobsManager.updateJob(jobID, "Decrypting...", 0, worker),
                    onProgress: (progress) => jobsManager.updateProgress(jobID, progress),
                }));

            if (signal.aborted) throw new DownloadCancelledError();

            // Save file
            jobsManager.updateJob(jobID, "Saving...", null); // Must specify null to reset progress
            console.debug(`Saving file ${file.name}...`);
            try {
                const savedTo = await saveBlob(fileDataBlob, file.name);
                onComplete?.();
                await explorerContext.presentSnackbar(
                    savedTo === "browser" ? "File downloaded" : "File saved to the documents folder",
                    "success",
                );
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

    /**
     * Downloads a file.
     *
     * If the file already exists on the device, the user will be prompted to override it.
     *
     * @param file the file to download
     * @param preloaded the pre-decrypted, complete file data. If provided, no fetch happens
     * @param onComplete called once the file has been saved
     */
    async function download(file: DownloadableFile, preloaded?: Blob, onComplete?: () => void) {
        // If on mobile, check if the file already exists
        if (await savedFileExists(file.name)) {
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
                            /* async */ handleDownload(file, preloaded, onComplete);
                            /* async */ explorerContext.dismissAlert();
                        },
                    },
                ],
            });
            return;
        }

        /* async */ handleDownload(file, preloaded, onComplete);
    }

    return { download };
}
