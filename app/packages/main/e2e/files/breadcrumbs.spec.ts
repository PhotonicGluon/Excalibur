import { expect, test } from "../fixtures";
import { expectPathToBe, expectURLToInclude, login } from "../support/commands";
import { UNICODE_NAME } from "./constants";
import { breadcrumb, breadcrumbs, createFolder, expectItemToExist, item, openFolder, renameItem } from "./helpers";

test.describe("Check Breadcrumbs", () => {
    test.beforeEach(async ({ page, account }) => {
        await login(page, account.username, account.password);
    });

    test("should handle single-nested folder", async ({ page }) => {
        // Create super folder
        const superFolderName = await createFolder(page);
        const superFolder = item(page, superFolderName);
        await expect(superFolder).toBeAttached();
        await expect(superFolder).toContainText(superFolderName);

        // Go in
        await superFolder.click();
        await expectURLToInclude(page, `/files/${encodeURIComponent(superFolderName)}`);

        // Check breadcrumbs
        await expect(await breadcrumbs(page)).toBeAttached();
        await expect(await breadcrumb(page, 1)).toContainText(superFolderName);
        await (await breadcrumb(page, 0)).click(); // Click on home
        await expectPathToBe(page, "/files");
        await expect((await breadcrumbs(page)).locator("ion-breadcrumb")).toHaveCount(1);
    });

    test("should handle multi-nested folder", async ({ page }) => {
        const NUM_NESTED_FOLDERS = 3;

        // Create folders
        let path = "/files";
        const folderNames = [];
        for (let i = 0; i < NUM_NESTED_FOLDERS; i++) {
            const aFolderName = await createFolder(page);
            const aFolder = item(page, aFolderName);
            await expect(aFolder).toBeAttached();

            folderNames.push(aFolderName);

            await aFolder.click();
            path += `/${encodeURIComponent(aFolderName)}`;
            await expectURLToInclude(page, path);
        }

        // Check breadcrumb names
        await expect(await breadcrumbs(page)).toBeAttached();
        for (let i = NUM_NESTED_FOLDERS - 1; i >= 0; i--) {
            await expect(await breadcrumb(page, i + 1)).toContainText(folderNames[i]);
        }

        // Check breadcrumb redirections
        for (let i = NUM_NESTED_FOLDERS - 1; i >= 0; i--) {
            await (await breadcrumb(page, i)).click();
            let expectedPath = "/files";
            for (let j = 0; j < i; j++) {
                expectedPath += `/${encodeURIComponent(folderNames[j])}`;
            }
            await expectPathToBe(page, expectedPath);
            await expect((await breadcrumbs(page)).locator("ion-breadcrumb")).toHaveCount(i + 1);
        }
    });

    test("should update after renaming a parent folder", async ({ page }) => {
        // Create nested folders
        const superFolderName = await createFolder(page);
        await item(page, superFolderName).click();
        await expectURLToInclude(page, `/files/${encodeURIComponent(superFolderName)}`);
        const subFolderName = await createFolder(page);
        await (await breadcrumb(page, 0)).click(); // Click on home

        // Rename the parent
        const newName = `New Name ${Date.now()}`;
        await renameItem(page, superFolderName, newName);
        await expectItemToExist(page, newName);

        // Going in should show the new name in the URL and breadcrumbs
        await item(page, newName).click();
        await expectURLToInclude(page, `/files/${encodeURIComponent(newName)}`);
        await expect(await breadcrumb(page, 1)).toContainText(newName);

        // Child should still be there, and its path should be built from the new parent name
        await item(page, subFolderName).click();
        await expectURLToInclude(page, `/files/${encodeURIComponent(newName)}/${encodeURIComponent(subFolderName)}`);
        await expect(await breadcrumb(page, 1)).toContainText(newName);
        await expect(await breadcrumb(page, 2)).toContainText(subFolderName);
    });

    test("should handle folder with unicode name", async ({ page, account }) => {
        const folderName = await createFolder(page, `${UNICODE_NAME} ${Date.now()}`);
        await item(page, folderName).click();
        await expectURLToInclude(page, `/files/${encodeURIComponent(folderName)}`);

        // Breadcrumb should show the decrypted name
        await expect(await breadcrumb(page, 1)).toContainText(folderName);

        // Name should survive logging in again (the keys do not survive a reload)
        await login(page, account.username, account.password);
        await openFolder(page, folderName);
        await expect(await breadcrumb(page, 1)).toContainText(folderName);
    });
});
