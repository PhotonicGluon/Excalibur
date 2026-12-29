import { type Page } from "@playwright/test";

import { expect, test } from "../../fixtures";
import { activePage, login, pullRefresh } from "../../support/commands";
import { SMALL_SIZE } from "../constants";
import {
    breadcrumbs,
    confirmMove,
    createFolder,
    expectItemToExist,
    expectItemToNotExist,
    expectToast,
    goBack,
    item,
    openFolder,
    renameItem,
    selectItemOption,
    uploadFileNamed,
} from "../helpers";

test.beforeEach(async ({ page, account }) => {
    await login(page, account.username, account.password);
});

// Helper functions
async function _moveItemInto(page: Page, itemName: string, destFolderName: string) {
    await selectItemOption(page, itemName, "Move");
    await item(page, destFolderName, "#move-modal").click();
    await confirmMove(page);
}

// Tests
test.describe("Folder Name Collisions", () => {
    test("should reject duplicate folder in the same folder", async ({ page }) => {
        const folderName = await createFolder(page);

        await expect(page.locator("ion-toast")).toHaveCount(0);
        await activePage(page).locator("ion-fab").first().click();
        await page.locator("#fab-create-folder").click();
        const input = page.locator(".alert-input-wrapper input");
        await input.click();
        await page.waitForTimeout(100); // For the focus to appear
        await input.fill(folderName);
        await page.locator(".alert-button-group button", { hasText: "Create" }).click();

        await expectToast(page, "Folder already exists", "danger");
        await expect(item(page, folderName)).toHaveCount(1);
    });

    test("should allow the same name in different folders", async ({ page }) => {
        const name = await createFolder(page);
        const parentName = await createFolder(page);

        await openFolder(page, parentName);
        await createFolder(page, name);
        await expectItemToExist(page, name);

        // The one in the root folder should be unaffected
        await goBack(page);
        await expectItemToExist(page, name);
    });

    test("should reject renaming onto a sibling's name", async ({ page }) => {
        const firstName = await createFolder(page);
        const secondName = await createFolder(page);

        await renameItem(page, firstName, secondName);
        await expectToast(page, "Failed to rename item: Item with that name already exists", "danger");

        // Both items should be unchanged
        await pullRefresh(page);
        await expect(item(page, firstName)).toHaveCount(1);
        await expect(item(page, secondName)).toHaveCount(1);
    });

    test("should reject moving into a folder that has the same name", async ({ page }) => {
        const name = await createFolder(page);
        const destName = await createFolder(page);

        // Put an item with the same name in the destination
        await openFolder(page, destName);
        await createFolder(page, name);
        await goBack(page);
        await expect((await breadcrumbs(page)).locator("ion-breadcrumb")).toHaveCount(1); // Wait for the navigation to complete
        await expect(item(page, name)).toHaveCount(1);

        await _moveItemInto(page, name, destName);
        await expect(page.locator(".alert-head")).toHaveText("Name conflicts");
        await expect(page.locator(".alert-message")).toContainText(name);
        await expect(page.locator(".alert-button-group button", { hasText: "Skip conflicts" })).toHaveCount(0);
        await page.locator(".alert-button-group button", { hasText: "Cancel" }).click();
        await page.locator("#move-modal-close").click();

        // The item should still be where it was
        await pullRefresh(page);
        await expectItemToExist(page, name);
    });

    test("should free the old name after moving", async ({ page }) => {
        const name = await createFolder(page);
        const destName = await createFolder(page);

        await _moveItemInto(page, name, destName);
        await expect(page.locator("#move-modal")).toBeHidden();
        await expectItemToNotExist(page, name);

        // The name should be usable again in the old folder
        await createFolder(page, name);
        await expectItemToExist(page, name);

        // And the moved item should still be in the destination
        await openFolder(page, destName);
        await expectItemToExist(page, name);
    });
});

test.describe("File Upload Collisions", () => {
    let fileName: string;
    let originalText: string;

    test.beforeEach(async ({ page }) => {
        // Upload a file, then upload a bigger one with the same name
        fileName = `collision-${Date.now()}.txt`;
        await uploadFileNamed(page, fileName);
        originalText = (await item(page, fileName).textContent()) ?? "";

        await uploadFileNamed(page, fileName, true, SMALL_SIZE);
        await expect(page.locator(".alert-head")).toHaveText(`${fileName} already exists`);
    });

    test("should leave the file alone when skipping", async ({ page }) => {
        await page.locator(".alert-button-group button", { hasText: "Skip This File" }).click();
        await expect(page.locator(".alert-head")).toHaveCount(0);

        await page.waitForTimeout(500); // Give a wrongly-started upload some time to finish
        await pullRefresh(page);
        await expect(item(page, fileName)).toHaveText(originalText);
    });

    test("should replace the file when overriding", async ({ page }) => {
        await page.locator(".alert-button-group button", { hasText: "Override This File" }).click();
        await expect(page.locator(".alert-head")).toHaveCount(0);

        await pullRefresh(page);
        await expect(item(page, fileName)).not.toHaveText(originalText);
        await expect(item(page, fileName)).toHaveCount(1);
    });

    test("should cancel the upload when aborting", async ({ page }) => {
        await page.locator(".alert-button-group button", { hasText: "Abort Upload" }).click();
        await expectToast(page, "File upload cancelled", "warning");

        await pullRefresh(page);
        await expect(item(page, fileName)).toHaveText(originalText);
    });
});
