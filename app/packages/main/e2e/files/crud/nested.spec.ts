import { BASE_URL } from "../../constants";
import { expect, test } from "../../fixtures";
import { expectURLToInclude, login } from "../../support/commands";
import { createFile, createFolder, goBack, item } from "../helpers";

test.describe("Nested Operations", () => {
    test.beforeEach(async ({ page, account }) => {
        await login(page, account.username, account.password);

        // Create super folder
        const superFolderName = await createFolder(page);
        const superFolder = item(page, superFolderName);
        await expect(superFolder).toBeAttached();
        await expect(superFolder).toContainText(superFolderName);

        // Go in
        await superFolder.click();
        await expectURLToInclude(page, `/files/${encodeURIComponent(superFolderName)}`);
    });

    test("should have a working back to parent folder button", async ({ page }) => {
        await goBack(page);
        await expect(page).toHaveURL(`${BASE_URL}/files/`);
    });

    test("should create nested folder", async ({ page }) => {
        await createFolder(page);
    });

    test("should create nested file", async ({ page }) => {
        await createFile(page, 1000);
    });
});
