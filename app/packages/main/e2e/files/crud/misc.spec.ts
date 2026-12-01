import { expect, test } from "../../fixtures";
import { login } from "../../support/commands";
import { createFolder, expectToast } from "../helpers";

test.describe("Miscellaneous Operations", () => {
    test.beforeEach(async ({ page, account }) => {
        await login(page, account.username, account.password);
    });

    test("should handle folder creation", async ({ page }) => {
        await expect(page.locator("ion-toast")).toHaveCount(0); // Clear leftover toasts from login
        const folderName = `Test Folder ${Date.now()}`;
        await createFolder(page, folderName, false);
        await expectToast(page, "Folder created");
    });
});
