import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { IonApp } from "@ionic/react";

import { File } from "@lib/files/structures";

import { AuthProvider, authContext } from "@components/auth/context";
import { explorerContext } from "@components/explorer/context";
import { Job } from "@components/explorer/jobs";
import { jobsContext } from "@components/explorer/jobs/context";
import { settingsContext } from "@components/settings/context";

import PreviewModal from "./PreviewModal";

const { downloadAndDecrypt, downloadAndDecryptHead, saveBlob, savedFileExists } = vi.hoisted(() => ({
    downloadAndDecrypt: vi.fn(),
    downloadAndDecryptHead: vi.fn(),
    saveBlob: vi.fn(),
    savedFileExists: vi.fn(),
}));

vi.mock("@lib/files/download", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@lib/files/download")>()),
    downloadAndDecrypt,
    downloadAndDecryptHead,
    saveBlob,
    savedFileExists,
}));

function makeFile(name: string, size: number = 1234): File {
    return {
        id: "file-uuid",
        parent_id: null,
        name,
        creation_time: 1577934245,
        fullpath: `/folder/${name}`,
        type: "file",
        size,
    };
}

interface RenderOptions {
    onClose?: () => void;
    onRename?: () => Promise<void>;
}

function renderModal(file: File, options: RenderOptions = {}) {
    return render(
        <IonApp>
            <authContext.Provider value={{ authInfo: null, vaultInfo: null } as unknown as AuthProvider}>
                <settingsContext.Provider
                    value={{
                        theme: "dark",
                        iconStyle: "default",
                        rowAlternatingColours: "normal",
                        fileSizeUnits: "si",
                        fileReadChunkSize: 262144,
                        concurrentUploadsLimit: 8,
                        cryptoKeyStrength: 128,
                        cryptoChunkSizeExponent: 16,
                        change: () => {},
                        save: () => Promise.resolve(),
                        checkUpdate: false,
                        checkUpdateInterval: 0,
                    }}
                >
                    <jobsContext.Provider
                        value={{
                            jobs: new Map(),
                            addJob: (_id: string, _job: Job) => {},
                            getJob: (_id: string) => ({
                                id: _id,
                                name: "",
                                description: "",
                                progress: 0,
                                direction: "download",
                            }),
                            updateJob: () => {},
                            updateProgress: () => {},
                            cancelJob: () => {},
                            deleteJob: () => {},
                            clearComplete: () => {},
                        }}
                    >
                        <explorerContext.Provider
                            value={{
                                path: "/",
                                onRename: options.onRename ?? (() => Promise.resolve()),
                                onMove: () => Promise.resolve(),
                                onDelete: () => Promise.resolve(),
                                openPreview: () => {},
                                presentAlert: () => Promise.resolve(),
                                dismissAlert: () => Promise.resolve(),
                                presentSnackbar: () => Promise.resolve(),
                                updateBlocking: () => {},
                            }}
                        >
                            <PreviewModal
                                file={file}
                                isOpen={true}
                                onClose={options.onClose ?? (() => {})}
                                onDidDismiss={() => {}}
                            />
                        </explorerContext.Provider>
                    </jobsContext.Provider>
                </settingsContext.Provider>
            </authContext.Provider>
        </IonApp>,
    );
}

describe("<PreviewModal />", () => {
    beforeEach(() => {
        vi.resetAllMocks();
        savedFileExists.mockResolvedValue(false);
        saveBlob.mockResolvedValue("browser");
    });

    it("shows the file name and details in the header", async () => {
        downloadAndDecryptHead.mockReturnValue(new Promise(() => {}));
        await renderModal(makeFile("notes.txt", 1234));
        await expect.element(page.getByTestId("preview-title")).toHaveTextContent("notes.txt");
        await expect.element(page.getByText("1.23 kB", { exact: false })).toBeInTheDocument();
    });

    it("shows 'Preview unavailable' for other files", async () => {
        await renderModal(makeFile("archive.zip"));
        await expect.element(page.getByTestId("preview-unavailable")).toBeInTheDocument();
        expect(downloadAndDecrypt).not.toHaveBeenCalled();
        expect(downloadAndDecryptHead).not.toHaveBeenCalled();
    });

    it("downloads the file from the toolbar", async () => {
        downloadAndDecrypt.mockResolvedValue(new Blob(["zip data"]));
        await renderModal(makeFile("archive.zip"));
        await page.getByRole("banner").getByRole("button", { name: "Download", exact: true }).click();
        await expect.poll(() => downloadAndDecrypt).toHaveBeenCalled();
        await expect.poll(() => saveBlob).toHaveBeenCalledWith(expect.any(Blob), "archive.zip");
    });

    it("closes from the close button", async () => {
        const onClose = vi.fn();
        await renderModal(makeFile("archive.zip"), { onClose });
        await page.getByRole("button", { name: "Close preview" }).click();
        await expect.poll(() => onClose).toHaveBeenCalled();
    });

    it("opens the actions menu without a duplicate Download entry, and closes before acting", async () => {
        const onClose = vi.fn();
        const onRename = vi.fn().mockResolvedValue(undefined);
        await renderModal(makeFile("archive.zip"), { onClose, onRename });

        await page.getByRole("button", { name: "More actions" }).click();
        await expect.element(page.getByCss("ion-popover .item").filter({ hasText: "Rename" })).toBeInTheDocument();
        await expect
            .element(page.getByCss("ion-popover .item").filter({ hasText: "Download" }))
            .not.toBeInTheDocument();

        await page.getByCss("ion-popover .item").filter({ hasText: "Rename" }).click();
        await expect.poll(() => onRename).toHaveBeenCalled();
        expect(onClose).toHaveBeenCalled();
    });
});
