import { expect, test } from "../../fixtures";
import { login, pullRefresh } from "../../support/commands";
import { LARGE_SIZE, SMALL_SIZE } from "../constants";
import {
    createFile,
    createFolder,
    expectItemToExist,
    expectItemToNotExist,
    expectToast,
    goBack,
    openFolder,
    renameItem,
    selectItemOption,
} from "../helpers";

test.beforeEach(async ({ page, account }) => {
    await login(page, account.username, account.password);

    // Wait for listener to connect
    await expect(page.locator("#directory-list-stats")).toBeAttached();
    await expect(page.locator("#directory-list-stats ion-icon")).toHaveAttribute("aria-label", "Listener connected");
});

test.describe("Upload and Download Operations", () => {
    test.describe("Single-file Upload and Download", () => {
        test("should handle empty file", async ({ page }) => {
            await createFile(page, 0);
        });

        test("should handle small file", async ({ page }) => {
            await createFile(page, SMALL_SIZE);
        });

        test("should handle large file", async ({ page }) => {
            await createFile(page, LARGE_SIZE);
        });
    });

    test.describe("Multi-file Upload and Download", () => {
        test("should handle empty files", async ({ page }) => {
            await createFile(
                page,
                Array.from({ length: 5 }, () => 0),
            );
        });

        test("should handle small files", async ({ page }) => {
            await createFile(
                page,
                Array.from({ length: 5 }, () => SMALL_SIZE),
            );
        });

        test("should handle large files", async ({ page }) => {
            await createFile(
                page,
                Array.from({ length: 3 }, () => LARGE_SIZE),
            );
        });
    });
});

test.describe("Rename Operations", () => {
    test("should rename folder", async ({ page, account }) => {
        // Create test item
        const folderName = await createFolder(page);
        await expectItemToExist(page, folderName);

        // Rename it
        const newName = `New Name ${Date.now()}`;
        await renameItem(page, folderName, newName);
        await expectToast(page, "Item renamed");

        await expectItemToNotExist(page, folderName);
        await expectItemToExist(page, newName);

        // The new name should come back from the server, both on refresh and on a new session
        await pullRefresh(page);
        await expectItemToExist(page, newName);
        await expectItemToNotExist(page, folderName);
        await login(page, account.username, account.password);
        await expectItemToExist(page, newName);
        await expectItemToNotExist(page, folderName);
    });

    test("should rename file", async ({ page }) => {
        // Create test item
        const [fileName] = await createFile(page, SMALL_SIZE);
        await expectItemToExist(page, fileName);

        // Rename it
        const newName = `new-name-${Date.now()}.txt`;
        await renameItem(page, fileName, newName);
        await expectToast(page, "Item renamed");

        await expectItemToNotExist(page, fileName);
        await expectItemToExist(page, newName);

        // The new name should come back from the server
        await pullRefresh(page);
        await expectItemToExist(page, newName);
        await expectItemToNotExist(page, fileName);
    });

    test("should keep children when renaming non-empty folder", async ({ page }) => {
        // Create folder with a nested folder
        const folderName = await createFolder(page);
        await openFolder(page, folderName);
        const childName = await createFolder(page);
        await goBack(page);

        // Rename the parent
        const newName = `New Name ${Date.now()}`;
        await renameItem(page, folderName, newName);
        await expectItemToExist(page, newName);
        await expectItemToNotExist(page, folderName);

        // Child should still be there, under the same name
        await openFolder(page, newName);
        await expectItemToExist(page, childName);
    });
});

test.describe("Deletion Operations", () => {
    test("should delete file", async ({ page }) => {
        // Create file
        const [fileName] = await createFile(page, SMALL_SIZE);
        await expectItemToExist(page, fileName);

        // Click on delete button
        await selectItemOption(page, fileName, "Delete");

        await expectItemToNotExist(page, fileName);
    });

    test("should allow reuse of the name of a deleted folder", async ({ page }) => {
        // Create then delete folder
        const folderName = await createFolder(page);
        await selectItemOption(page, folderName, "Delete");
        await expectItemToNotExist(page, folderName);
        await expect(page.locator("ion-toast")).toHaveCount(0);

        // Creating a folder with the same name should now work
        await createFolder(page, folderName);
        await expectItemToExist(page, folderName);
    });

    test("should delete empty folder", async ({ page }) => {
        // Create folder
        const folderName = await createFolder(page);
        await expectItemToExist(page, folderName);

        // Click on delete button
        await selectItemOption(page, folderName, "Delete");

        await expectItemToNotExist(page, folderName);
    });

    test("should delete non-empty folder", async ({ page }) => {
        // Create folder
        const folderName = await createFolder(page);
        await openFolder(page, folderName);
        await createFolder(page); // Creates a folder within the original folder
        await goBack(page);

        // Click on delete button
        await selectItemOption(page, folderName, "Delete");

        // Confirm the deletion
        await expect(page.locator(".alert-wrapper")).toBeAttached();
        await page.locator(".alert-wrapper .alert-button", { hasText: "Delete" }).click();
        await expectItemToNotExist(page, folderName);
    });
});
