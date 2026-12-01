import { type Page } from "@playwright/test";

import { expect, test } from "../fixtures";
import { login, selectMenuItem } from "../support/commands";
import { createFolder, goBack, item, openFolder } from "./helpers";

// Helper functions
async function _openSearch(page: Page) {
    await selectMenuItem(page, "Search");
    await expect(page.locator("#search-modal")).toBeVisible();
}

async function _search(page: Page, query: string) {
    const input = page.locator("#search-modal ion-searchbar input");
    await input.focus(); // Focus first, so that the (overlapping) close button is not clicked
    await input.fill(query);
}

// Tests
test.describe("Search Operations", () => {
    test.beforeEach(async ({ page, account }) => {
        await login(page, account.username, account.password);
    });

    test("should find item by exact name", async ({ page }) => {
        const folderName = await createFolder(page, `Searchable ${Date.now()}`);

        await _openSearch(page);
        await _search(page, folderName);
        await expect(item(page, folderName, "#search-modal")).toBeAttached();
    });

    test("should find item despite typos", async ({ page }) => {
        const word = `Apple-${Date.now()}`;
        const folderName = await createFolder(page, word);

        await _openSearch(page);
        await _search(page, word.replace("pp", "p")); // Drop a letter
        await expect(item(page, folderName, "#search-modal")).toBeAttached();
    });

    test("should find nested item", async ({ page }) => {
        const superFolderName = await createFolder(page);
        await openFolder(page, superFolderName);
        const nestedFolderName = await createFolder(page, `Nested Searchable ${Date.now()}`);
        await goBack(page);

        await _openSearch(page);
        await _search(page, nestedFolderName);
        await expect(item(page, nestedFolderName, "#search-modal")).toBeAttached();
    });
});
