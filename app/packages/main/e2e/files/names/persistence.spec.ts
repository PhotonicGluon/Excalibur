import { expect, test } from "../../fixtures";
import { expectURLToInclude, login, pullRefresh } from "../../support/commands";
import { SMALL_SIZE, UNICODE_NAME } from "../constants";
import { breadcrumb, createFile, createFolder, expectItemToExist, goBack, item, openFolder } from "../helpers";

test.beforeEach(async ({ page, account }) => {
    await login(page, account.username, account.password);
});

test.describe("Name Persistence", () => {
    test("should decrypt nested names in a new session", async ({ page, account }) => {
        // Create a nested structure, with a file at the bottom
        const outerName = await createFolder(page, `${UNICODE_NAME} ${Date.now()}`);
        await openFolder(page, outerName);
        const innerName = await createFolder(page);
        await openFolder(page, innerName);
        const [fileName] = await createFile(page, SMALL_SIZE);

        // Log in again
        await login(page, account.username, account.password);

        // Navigate down to the file
        await item(page, outerName).click();
        await expectURLToInclude(page, `/files/${encodeURIComponent(outerName)}`);
        await openFolder(page, innerName);
        await expectURLToInclude(page, `/files/${encodeURIComponent(outerName)}/${encodeURIComponent(innerName)}`);
        await expectItemToExist(page, fileName);

        // Breadcrumbs should show the decrypted names
        await expect(await breadcrumb(page, 1)).toContainText(outerName);
        await expect(await breadcrumb(page, 2)).toContainText(innerName);
    });

    test("should keep names of folder contents after navigating around", async ({ page }) => {
        const folderName = await createFolder(page);
        await openFolder(page, folderName);
        const childNames = [await createFolder(page), await createFolder(page)];
        await goBack(page);

        // Go in and out of the folder, refreshing from the server each time
        for (let i = 0; i < 2; i++) {
            await openFolder(page, folderName);
            await pullRefresh(page);
            for (const childName of childNames) {
                await expectItemToExist(page, childName);
            }
            await goBack(page);
        }
    });
});
