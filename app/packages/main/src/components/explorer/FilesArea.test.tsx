import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { IonApp } from "@ionic/react";

import { Directory } from "@lib/files/structures";

import { fakeAuth } from "../../test/fakes";
import { authContext } from "../auth/context";
import { VaultIndexProvider, vaultIndexContext } from "../files/context";
import { settingsContext } from "../settings/context";
import FilesArea from "./FilesArea";
import { explorerContext } from "./context";

// Neither the WebSocket listener nor uploading are relevant here
vi.mock("@api/files", () => ({ directoryChangesListener: vi.fn(() => () => {}) }));
vi.mock("@lib/hooks/upload-file", () => ({ useUploadFile: () => ({ onDropFileItem: vi.fn() }) }));

function makeDirectory(path: string): Directory {
    return {
        id: `dir-${path}`,
        parent_id: null,
        name: path,
        creation_time: 1000000000,
        fullpath: path,
        type: "directory",
        items: [
            {
                id: `file-${path}`,
                parent_id: `dir-${path}`,
                name: `file in ${path}.txt`,
                creation_time: 1000000000,
                fullpath: `${path}/file.txt`,
                size: 100,
                type: "file",
            },
        ],
    };
}

describe("<FilesArea />", () => {
    const listdirByPath = vi.fn<VaultIndexProvider["listdirByPath"]>();
    const presentSnackbar = vi.fn(() => Promise.resolve());

    // Must be stable across renders, like the real provider's value
    const vaultIndex = { listdirByPath, invalidate: vi.fn() } as unknown as VaultIndexProvider;
    const auth = fakeAuth();

    function Harness({ path, refreshTrigger }: { path: string; refreshTrigger: number }) {
        return (
            <IonApp>
                <authContext.Provider value={auth}>
                    <vaultIndexContext.Provider value={vaultIndex}>
                        <explorerContext.Provider
                            value={{
                                path,
                                onRename: () => Promise.resolve(),
                                onMove: () => Promise.resolve(),
                                onDelete: () => Promise.resolve(),
                                presentAlert: () => Promise.resolve(),
                                dismissAlert: () => Promise.resolve(),
                                presentSnackbar,
                                updateBlocking: () => {},
                            }}
                        >
                            <settingsContext.Provider
                                value={{
                                    theme: "dark",
                                    iconStyle: "default",
                                    rowAlternatingColours: "off",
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
                                <FilesArea viewLayout="list" refreshTrigger={refreshTrigger} />
                            </settingsContext.Provider>
                        </explorerContext.Provider>
                    </vaultIndexContext.Provider>
                </authContext.Provider>
            </IonApp>
        );
    }

    const skeletons = () => page.getByCss("ion-skeleton-text");

    beforeEach(() => {
        listdirByPath.mockReset();
        presentSnackbar.mockClear();
        listdirByPath.mockImplementation(async (path) => ({ success: true, directory: makeDirectory(path) }));
    });

    it("lists the directory exactly once on mount", async () => {
        await render(<Harness path="." refreshTrigger={0} />);

        await expect.element(page.getByText("file in ..txt")).toBeInTheDocument();
        expect(listdirByPath).toHaveBeenCalledTimes(1);
        expect(listdirByPath).toHaveBeenCalledWith(".");
    });

    it("lists the directory exactly once when the path changes", async () => {
        const { rerender } = await render(<Harness path="." refreshTrigger={0} />);
        await expect.element(page.getByText("file in ..txt")).toBeInTheDocument();
        listdirByPath.mockClear();

        await rerender(<Harness path="docs" refreshTrigger={0} />);

        await expect.element(page.getByText("file in docs.txt")).toBeInTheDocument();
        expect(listdirByPath).toHaveBeenCalledTimes(1);
        expect(listdirByPath).toHaveBeenCalledWith("docs");
    });

    it("lists the directory exactly once when a refresh is triggered", async () => {
        const { rerender } = await render(<Harness path="." refreshTrigger={0} />);
        await expect.element(page.getByText("file in ..txt")).toBeInTheDocument();
        listdirByPath.mockClear();

        await rerender(<Harness path="." refreshTrigger={1} />);

        await expect.element(page.getByText("file in ..txt")).toBeInTheDocument();
        expect(listdirByPath).toHaveBeenCalledTimes(1);
    });

    it("shows the error and a retry button if the first listing fails, instead of staying on skeletons", async () => {
        listdirByPath.mockResolvedValueOnce({ success: false, error: "Request timeout" });
        await render(<Harness path="." refreshTrigger={0} />);

        await expect.element(page.getByText("Failed to load: Request timeout")).toBeInTheDocument();
        await expect.element(page.getByRole("button", { name: "Retry" })).toBeInTheDocument();
        await expect.element(skeletons()).not.toBeInTheDocument();
        expect(presentSnackbar).toHaveBeenCalledWith("Failed to refresh contents", "danger");

        // Retrying recovers
        await page.getByRole("button", { name: "Retry" }).click();
        await expect.element(page.getByText("file in ..txt")).toBeInTheDocument();
        await expect.element(page.getByText("Failed to load", { exact: false })).not.toBeInTheDocument();
        expect(listdirByPath).toHaveBeenCalledTimes(2);
    });

    it("ignores the failure of a request that was superseded by a newer one", async () => {
        let failFirst!: () => void;
        listdirByPath.mockImplementationOnce(
            () => new Promise((resolve) => (failFirst = () => resolve({ success: false, error: "Too slow" }))),
        );
        const { rerender } = await render(<Harness path="." refreshTrigger={0} />);

        // A newer request finishes first...
        await rerender(<Harness path="." refreshTrigger={1} />);
        await expect.element(page.getByText("file in ..txt")).toBeInTheDocument();

        // ...so the older request failing afterwards must change nothing
        failFirst();
        await new Promise((resolve) => setTimeout(resolve, 50));
        await expect.element(page.getByText("file in ..txt")).toBeInTheDocument();
        await expect.element(page.getByText("Failed to load", { exact: false })).not.toBeInTheDocument();
        expect(presentSnackbar).not.toHaveBeenCalled();
    });
});
