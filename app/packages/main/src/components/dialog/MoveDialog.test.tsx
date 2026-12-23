import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { IonApp } from "@ionic/react";

import { Directory } from "@lib/files/structures";

import { moveItems } from "@api/files";

import { authContext } from "@components/auth/context";
import { ExplorerContext, explorerContext } from "@components/explorer/context";
import { VaultIndexProvider, vaultIndexContext } from "@components/files/context";
import { settingsContext } from "@components/settings/context";

import { fakeAuth } from "@test/fakes";

import MoveDialog from "./MoveDialog";

vi.mock("@api/files", () => ({ checkNames: vi.fn(), moveItems: vi.fn() }));

const folder = (id: string, name: string, fullpath: string): Directory => ({
    id,
    parent_id: "root",
    name,
    creation_time: 0,
    fullpath,
    type: "directory",
    items: null,
});

const listings: Record<string, Directory> = {
    ".": { ...folder("root", "", "."), items: [folder("selected", "Selected", "Selected")] },
    source: folder("source", "source", "source"),
};

const names: Record<string, string> = { a: "a.txt", b: "b.txt", selected: "Selected" };

describe("<MoveDialog />", () => {
    const presentAlert = vi.fn().mockResolvedValue(undefined);
    const presentSnackbar = vi.fn().mockResolvedValue(undefined);

    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(moveItems).mockResolvedValue({ success: true });
    });

    /** Renders the dialog with `source` as the current folder, then goes to the root folder */
    async function renderAtRoot(itemIDs: string[], unreadable: boolean = false) {
        const vaultIndex = {
            listdirByPath: async (path: string) => ({ success: true, directory: listings[path] }),
            getItem: async (id: string) => ({
                success: true,
                item: { id, name: names[id], name_unreadable: unreadable },
            }),
            invalidate: () => {},
        } as unknown as VaultIndexProvider;

        await render(
            <IonApp>
                <authContext.Provider value={fakeAuth()}>
                    <settingsContext.Provider value={{ iconStyle: "default", rowAlternatingColours: "off" } as never}>
                        <vaultIndexContext.Provider value={vaultIndex}>
                            <explorerContext.Provider
                                value={{ path: "source", presentAlert, presentSnackbar } as unknown as ExplorerContext}
                            >
                                <MoveDialog isOpen={true} onDidDismiss={() => {}} itemIDs={itemIDs} />
                            </explorerContext.Provider>
                        </vaultIndexContext.Provider>
                    </settingsContext.Provider>
                </authContext.Provider>
            </IonApp>,
        );
        await page.getByText("(Go Back)").click();
        await expect.element(page.getByCss('[data-name="Selected"]')).toBeInTheDocument();
    }

    const confirm = () => page.getByCss("#move-modal-confirm").click();

    it("refuses to move items whose names cannot be read", async () => {
        await renderAtRoot(["a"], true);
        await confirm();

        await expect.poll(() => presentSnackbar.mock.calls.length).toBe(1);
        expect(moveItems).not.toHaveBeenCalled();
    });
});
