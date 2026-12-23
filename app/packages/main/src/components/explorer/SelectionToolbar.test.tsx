import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { IonApp } from "@ionic/react";

import { Directory, File } from "@lib/files/structures";

import SelectionToolbar from "./SelectionToolbar";
import { ExplorerContext, explorerContext } from "./context";
import { selectionContext, useProvideSelection } from "./selection/context";

const makeFile = (id: string): File => ({
    id,
    parent_id: "dir",
    name: `${id}.txt`,
    creation_time: 0,
    fullpath: `folder/${id}.txt`,
    size: 1,
    type: "file",
});

const makeListing = (ids: string[], fullpath: string = "folder"): Directory => ({
    id: "dir",
    parent_id: "root",
    name: "folder",
    creation_time: 0,
    fullpath,
    type: "directory",
    items: ids.map(makeFile),
});

const onDeleteMany = vi.fn().mockResolvedValue(undefined);
const onMoveMany = vi.fn().mockResolvedValue(undefined);

// Mock download selection to always succeed, so that we can test (de)selection after download
const { downloadSelection } = vi.hoisted(() => ({
    downloadSelection: vi.fn(async (_items: unknown[], onComplete: () => void) => onComplete()),
}));
vi.mock("@components/explorer/download", () => ({ useSelectionDownload: () => downloadSelection }));

const ACTION_MAP: Record<string, () => void> = {
    delete: onDeleteMany,
    move: onMoveMany,
};

const Harness: React.FC<{ path: string }> = ({ path }) => {
    const selection = useProvideSelection(path, () => {});
    return (
        <IonApp>
            <button id="enter" onClick={() => selection.enter()} />
            <button id="list" onClick={() => selection.setListing(makeListing(["a", "b"]))} />
            <button id="list-without-a" onClick={() => selection.setListing(makeListing(["b"]))} />
            <button id="list-elsewhere" onClick={() => selection.setListing(makeListing(["c"], "other"))} />
            <button id="toggle-a" onClick={() => selection.toggle("a")} />
            <explorerContext.Provider value={{ onDeleteMany, onMoveMany } as unknown as ExplorerContext}>
                <selectionContext.Provider value={selection}>
                    <SelectionToolbar isJobsDialogOpen={false} />
                </selectionContext.Provider>
            </explorerContext.Provider>
        </IonApp>
    );
};

describe("<SelectionToolbar />", () => {
    const click = (id: string) => page.getByCss(`#${id}`).click();
    const count = () => page.getByCss("#selection-count");

    async function renderSelecting() {
        const result = await render(<Harness path="folder" />);
        await click("enter");
        await click("list");
        return result;
    }

    it("is only shown while selecting", async () => {
        await render(<Harness path="folder" />);
        await expect.element(page.getByCss("#selection-toolbar")).not.toBeInTheDocument();
        await click("enter");
        await expect.element(count()).toHaveTextContent("0 selected");
        await click("selection-cancel");
        await expect.element(page.getByCss("#selection-toolbar")).not.toBeInTheDocument();
    });

    it("selects all and none", async () => {
        await renderSelecting();
        await click("selection-select-all");
        await expect.element(count()).toHaveTextContent("2 selected");
        await click("selection-select-all");
        await expect.element(count()).toHaveTextContent("0 selected");
    });

    it("deselects items that leave the folder", async () => {
        await renderSelecting();
        await click("toggle-a");
        await expect.element(count()).toHaveTextContent("1 selected");
        await click("list-elsewhere"); // The listing of another folder is ignored
        await expect.element(count()).toHaveTextContent("1 selected");
        await click("list-without-a");
        await expect.element(count()).toHaveTextContent("0 selected");
    });

    it("ends the selection when the path changes", async () => {
        const { rerender } = await renderSelecting();
        await rerender(<Harness path="other" />);
        await expect.element(page.getByCss("#selection-toolbar")).not.toBeInTheDocument();
        await rerender(<Harness path="folder" />);
        await expect.element(page.getByCss("#selection-toolbar")).not.toBeInTheDocument();
    });

    it.each(["delete", "move", "download"])("%s enabled only when something is selected", async (action) => {
        await renderSelecting();
        await expect.element(page.getByCss(`#selection-${action}`)).toHaveAttribute("aria-disabled", "true");
        await click("toggle-a");
        await expect.element(page.getByCss(`#selection-${action}`)).not.toHaveAttribute("aria-disabled", "true");
        await click(`selection-${action}`);
        if (action === "download") {
            // Should deselect all selected items
            expect(downloadSelection).toHaveBeenCalledWith([makeFile("a")], expect.any(Function));
            await expect.element(count()).toHaveTextContent("0 selected");
            return;
        }
        expect(ACTION_MAP[action]).toHaveBeenCalledWith(["a"]);
    });
});
