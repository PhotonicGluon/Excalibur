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

    it("shows the error if the first listing fails instead of staying on skeletons", async () => {
        listdirByPath.mockResolvedValueOnce({ success: false, error: "Request timeout" });
        await render(<Harness path="." refreshTrigger={0} />);

        await expect.element(page.getByText("Failed to load: Request timeout")).toBeInTheDocument();
        await expect.element(page.getByRole("button", { name: "Retry" })).toBeInTheDocument();
        await expect.element(skeletons()).not.toBeInTheDocument();
        expect(presentSnackbar).toHaveBeenCalledWith("Failed to refresh contents", "danger");
    });
});
