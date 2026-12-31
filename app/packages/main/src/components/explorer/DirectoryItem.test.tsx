import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { IonApp } from "@ionic/react";
import { documentOutline, musicalNotesOutline } from "ionicons/icons";

import { File } from "@lib/files/structures";

import { settingsContext } from "@components/settings/context";

import DirectoryItem, { ContainerProps } from "./DirectoryItem";
import { explorerContext } from "./context";
import { Job } from "./jobs";
import { jobsContext } from "./jobs/context";

describe("<DirectoryItem />", () => {
    function renderComponent(
        props: Partial<
            ContainerProps & {
                renameHook: () => Promise<void>;
                moveHook: () => Promise<void>;
                deleteHook: () => Promise<void>;
                previewHook: (file: File) => void;
            }
        > = {
            renameHook: () => Promise.resolve(),
            moveHook: () => Promise.resolve(),
            deleteHook: () => Promise.resolve(),
        },
    ) {
        const defaultProps: ContainerProps = {
            isGridType: false,
            oddRow: true,
            name: "Sample File.txt",
            creation_time: 1577934245, // 2020-01-02 03:04:05
            fullpath: "/some/path",
            size: 123456,
            type: "file",
            ...props,
        };

        return render(
            <IonApp>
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
                            getJob: (_id: string) => {
                                return { id: _id, name: "", description: "", progress: 0, direction: "upload" };
                            },
                            updateJob: (_id: string, _newStatus: string, _newProgress?: number | null) => {},
                            updateProgress: (_id: string, _newProgress: number | null) => {},
                            cancelJob: (_id: string) => {},
                            deleteJob: (_id: string) => {},
                            clearComplete: () => {},
                        }}
                    >
                        <explorerContext.Provider
                            value={{
                                path: "/",
                                onRename: (_itemID, _path) => props.renameHook!(),
                                onMove: (_itemID) => props.moveHook!(),
                                onDelete: (_itemID, _isDir) => props.deleteHook!(),
                                onDeleteMany: () => Promise.resolve(),
                                onMoveMany: () => Promise.resolve(),
                                openPreview: (file) => props.previewHook?.(file),
                                presentAlert: () => Promise.resolve(),
                                dismissAlert: () => Promise.resolve(),
                                presentSnackbar: () => Promise.resolve(),
                                updateBlocking: () => Promise.resolve(),
                            }}
                        >
                            <DirectoryItem id="directory-item" {...defaultProps} />
                        </explorerContext.Provider>
                    </jobsContext.Provider>
                </settingsContext.Provider>
            </IonApp>,
        );
    }

    it("renders correctly", async () => {
        await renderComponent();
        await expect.element(page.getByCss("#directory-item")).toBeInTheDocument();

        // Correct icon should be present
        await expect.element(page.getByCss("#directory-item ion-icon").first()).toBeInTheDocument();
        await expect.element(page.getByCss("#directory-item ion-icon").first()).toHaveAttribute("icon");

        // Correct name should be present
        await expect.element(page.getByCss("#directory-item ion-label")).toBeInTheDocument();
        await expect.element(page.getByCss("#directory-item ion-label")).toHaveTextContent("Sample File.txt");

        // Correct size should be present
        await expect.element(page.getByCss("#directory-item ion-note").first()).toBeInTheDocument();
        await expect.element(page.getByCss("#directory-item ion-note").nth(0)).toHaveTextContent("123.46 kB");

        // Correct creation time should be present
        await expect.element(page.getByCss("#directory-item ion-note").nth(1)).toHaveTextContent("2020-01-02 03:04:05");
    });

    it("renders skeleton when pending", async () => {
        await renderComponent({ name: undefined, fullpath: undefined, type: undefined });

        await expect.element(page.getByCss("#directory-item")).toBeInTheDocument();
        await expect.element(page.getByCss("ion-skeleton-text").first()).toBeInTheDocument();
    });

    it("renders when disabled", async () => {
        await renderComponent({ disabled: true });
        await expect.element(page.getByCss("#directory-item ion-label")).toHaveAttribute("color", "light");
    });

    it("has correct icon for defined MIME type", async () => {
        await renderComponent({ name: "Sample File.mp3" });
        await expect
            .element(page.getByCss("#directory-item ion-icon").first())
            .toHaveAttribute("icon", musicalNotesOutline);
    });

    it("has correct default icon for undefined MIME type", async () => {
        await renderComponent({ name: "Sample File.fake-extension" });
        await expect
            .element(page.getByCss("#directory-item ion-icon").first())
            .toHaveAttribute("icon", documentOutline);
    });

    it("calls rename hook when rename button is clicked", async () => {
        const renameHook = vi.fn().mockResolvedValue(undefined);
        await renderComponent({ renameHook });
        await page.getByCss("#directory-item .button").click();
        await page.getByCss(".item").filter({ hasText: "Rename" }).click();
        await expect.poll(() => renameHook).toHaveBeenCalled();
    });

    it("calls move hook when move button is clicked", async () => {
        const moveHook = vi.fn().mockResolvedValue(undefined);
        await renderComponent({ moveHook });
        await page.getByCss("#directory-item .button").click();
        await page.getByCss(".item").filter({ hasText: "Move" }).click();
        await expect.poll(() => moveHook).toHaveBeenCalled();
    });

    it("calls delete hook when delete button is clicked", async () => {
        const deleteHook = vi.fn().mockResolvedValue(undefined);
        await renderComponent({ deleteHook });
        await page.getByCss("#directory-item .button").click();
        await page.getByCss(".item").filter({ hasText: "Delete" }).click();
        await expect.poll(() => deleteHook).toHaveBeenCalled();
    });

    it("calls overridden click handler when provided", async () => {
        const clickHook = vi.fn();
        await renderComponent({ onClickItemOverride: clickHook });
        await page.getByCss("#directory-item ion-grid").click();
        await expect.poll(() => clickHook).toHaveBeenCalled();
    });

    it("opens the preview when a file is clicked", async () => {
        const previewHook = vi.fn();
        await renderComponent({ previewHook, itemUUID: "file-uuid" });
        await page.getByCss("#directory-item ion-grid").click();
        await expect
            .poll(() => previewHook)
            .toHaveBeenCalledWith({
                id: "file-uuid",
                parent_id: null,
                name: "Sample File.txt",
                creation_time: 1577934245,
                fullpath: "/some/path",
                type: "file",
                size: 123456,
            });
    });

    describe("ellipsis menu", () => {
        it("shows the file name", async () => {
            await renderComponent({ itemUUID: "file-uuid" });
            await page.getByCss("#directory-item .button").click();
            await expect.element(page.getByCss("ion-text").filter({ hasText: "Sample File.txt" })).toBeInTheDocument();
        });

        it("offers Download in the ellipsis menu for files only", async () => {
            await renderComponent({ itemUUID: "file-uuid" });
            await page.getByCss("#directory-item .button").click();
            await expect.element(page.getByCss(".item").filter({ hasText: "Download" })).toBeInTheDocument();
        });

        it("does not offer Download in the ellipsis menu for directories", async () => {
            await renderComponent({ itemUUID: "dir-uuid", type: "directory", size: undefined });
            await page.getByCss("#directory-item .button").click();
            await expect.element(page.getByCss(".item").filter({ hasText: "Rename" })).toBeInTheDocument();
            await expect.element(page.getByCss(".item").filter({ hasText: "Download" })).not.toBeInTheDocument();
        });
    });

    describe("selection mode", () => {
        it("toggles instead of acting", async () => {
            const onToggle = vi.fn();
            const clickHook = vi.fn();
            await renderComponent({ isSelecting: true, selected: false, onToggle, onClickItemOverride: clickHook });

            await expect.element(page.getByCss("#directory-item ion-checkbox")).toBeInTheDocument();
            await expect
                .element(page.getByCss("#directory-item [data-selected]"))
                .toHaveAttribute("data-selected", "false");
            await expect.element(page.getByCss("#directory-item .button")).not.toBeInTheDocument();

            await page.getByCss("#directory-item ion-grid").click();
            expect(onToggle).toHaveBeenCalledOnce();
            expect(clickHook).not.toHaveBeenCalled();
        });

        it("shows a selected item in grid layout", async () => {
            await renderComponent({ isSelecting: true, selected: true, isGridType: true });
            await expect
                .element(page.getByCss("#directory-item [data-selected]"))
                .toHaveAttribute("data-selected", "true");
            await expect
                .element(page.getByCss("#directory-item ion-grid ion-checkbox"))
                .toHaveClass("checkbox-checked");
        });

        it("cannot select the parent item", async () => {
            const clickHook = vi.fn();
            await renderComponent({ type: "parent", isSelecting: true, onClickItemOverride: clickHook });

            await expect.element(page.getByCss("#directory-item ion-checkbox")).not.toBeInTheDocument();
            await page.getByCss("#directory-item ion-grid").click();
            await expect.poll(() => clickHook).toHaveBeenCalled();
        });

        it("starts a selection from the item menu", async () => {
            const onSelect = vi.fn();
            await renderComponent({ onSelect });
            await page.getByCss("#directory-item .button").click();
            await page.getByCss(".item").filter({ hasText: "Select" }).click();
            await expect.poll(() => onSelect).toHaveBeenCalled();
        });
    });
});
