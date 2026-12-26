import { type Download, type Page } from "@playwright/test";
import { readFile } from "fs/promises";

import { unzipStored } from "../../../src/test/unzip";
import { expect, test } from "../../fixtures";
import { activePage, login, pullRefresh, selectMenuItem } from "../../support/commands";
import { LARGE_SIZE, SMALL_SIZE } from "../constants";
import {
    confirmMove,
    createFile,
    createFolder,
    downloadViaPreview,
    expectItemToExist,
    expectItemToNotExist,
    expectToast,
    goBack,
    item,
    openFolder,
    selectItemOption,
} from "../helpers";

test.beforeEach(async ({ page, account }) => {
    await login(page, account.username, account.password);
});

// Helper functions
const toolbarButton = (page: Page, action: string) => activePage(page).locator(`#selection-${action}`);
const selectionCount = (page: Page) => activePage(page).locator("#selection-count");

/** Starts selecting from the header menu, then selects the named items */
async function _select(page: Page, names: string[]) {
    await selectMenuItem(page, "Select");
    for (const name of names) {
        await item(page, name).click();
    }
    await expect(selectionCount(page)).toHaveText(`${names.length} selected`);
}

async function _readDownload(download: Download): Promise<Uint8Array> {
    return new Uint8Array(await readFile(await download.path()));
}

/** Does something that starts a download, and gets the downloaded file */
async function _download(page: Page, start: () => Promise<void>) {
    const downloadEvent = page.waitForEvent("download");
    await start();
    const download = await downloadEvent;
    return { name: download.suggestedFilename(), data: await _readDownload(download) };
}

// Tests
test.describe("Multi-Select", () => {
    test("should delete a mix of files and folders", async ({ page }) => {
        const [keptName, deletedName] = await createFile(page, [SMALL_SIZE, SMALL_SIZE]);
        const folderName = await createFolder(page);
        await openFolder(page, folderName);
        await createFolder(page);
        await goBack(page);

        await _select(page, [deletedName, folderName]);
        await toolbarButton(page, "delete").click();
        await expect(page.locator(".alert-message")).toHaveText(
            "Delete 2 items (1 folder, including all contents of folders)?",
        );
        await page.locator(".alert-button-group button", { hasText: "Delete" }).click();

        await expectToast(page, "Deleted 2 items");
        await expect(selectionCount(page)).toHaveText("0 selected");
        await pullRefresh(page);
        await expectItemToExist(page, keptName);
        await expectItemToNotExist(page, deletedName);
        await expectItemToNotExist(page, folderName);
    });

    test("should move several items, skipping name conflicts", async ({ page }) => {
        const [fileName] = await createFile(page, SMALL_SIZE);
        const conflictName = await createFolder(page);
        const destName = await createFolder(page);
        await openFolder(page, destName);
        await createFolder(page, conflictName);
        await goBack(page);

        await _select(page, [fileName, conflictName]);
        await toolbarButton(page, "move").click();
        await item(page, destName, "#move-modal").click();
        await confirmMove(page);
        await expect(page.locator(".alert-message")).toContainText(conflictName);
        await page.locator(".alert-button-group button", { hasText: "Skip conflicts" }).click();

        await expect(page.locator("#move-modal")).toBeHidden();
        await expect(selectionCount(page)).toHaveText("0 selected");
        await toolbarButton(page, "cancel").click();
        await pullRefresh(page);
        await expectItemToExist(page, conflictName);
        await expectItemToNotExist(page, fileName);
        await openFolder(page, destName);
        await expectItemToExist(page, fileName);
    });

    test("should download a folder and several items as zip archives", async ({ page }) => {
        // Build a tree: a file, and a folder holding a file and an empty folder
        const [rootFile] = await createFile(page, SMALL_SIZE);
        const folderName = await createFolder(page);
        await openFolder(page, folderName);
        const [nestedFile] = await createFile(page, LARGE_SIZE);
        const emptyName = await createFolder(page);
        const nested = await _download(page, () => downloadViaPreview(page, nestedFile));
        await goBack(page);
        const root = await _download(page, () => downloadViaPreview(page, rootFile));

        // One folder
        await selectItemOption(page, folderName, "Select");
        await expect(selectionCount(page)).toHaveText("1 selected");
        const folderZip = await _download(page, () => toolbarButton(page, "download").click());

        expect(folderZip.name).toBe(`${folderName}.zip`);
        const folderEntries = unzipStored(folderZip.data);
        expect([...folderEntries.keys()].sort()).toEqual(
            [`${folderName}/${nestedFile}`, `${folderName}/${emptyName}/`].sort(),
        );
        expect(Buffer.from(folderEntries.get(`${folderName}/${nestedFile}`)!).equals(nested.data)).toBe(true);

        // A file and a folder
        await expect(selectionCount(page)).toHaveText("0 selected");
        await item(page, rootFile).click();
        await item(page, folderName).click();
        const mixedZip = await _download(page, () => toolbarButton(page, "download").click());

        expect(mixedZip.name).toMatch(/^Excalibur-\d{8}-\d{6}\.zip$/);
        const mixedEntries = unzipStored(mixedZip.data);
        expect(mixedEntries.size).toBe(3);
        expect(Buffer.from(mixedEntries.get(rootFile)!).equals(root.data)).toBe(true);
        expect(Buffer.from(mixedEntries.get(`${folderName}/${nestedFile}`)!).equals(nested.data)).toBe(true);
    });
});
