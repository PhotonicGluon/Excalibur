import { expect, test } from "../../fixtures";
import { login, pullRefresh } from "../../support/commands";
import { SMALL_SIZE } from "../constants";
import {
    confirmMove,
    createFile,
    createFolder,
    expectItemToExist,
    expectItemToNotExist,
    expectToast,
    goBack,
    item,
    openFolder,
    selectItemOption,
} from "../helpers";

test.describe("Moving Operations", () => {
    let fileName: string;
    let folderName: string;

    test.beforeEach(async ({ page, account }) => {
        await login(page, account.username, account.password);

        // Create test file and folder
        fileName = (await createFile(page, SMALL_SIZE, true))[0];
        folderName = await createFolder(page);
    });

    test("should handle simple moving", async ({ page }) => {
        // Clicking on move button should bring up move dialog
        await selectItemOption(page, fileName, "Move");
        await expect(page.locator("#move-modal ion-title")).toHaveText("Select Destination");

        // Click into destination folder and confirm move
        await item(page, folderName, "#move-modal").click();
        await confirmMove(page);
        await expect(page.locator("#move-modal")).toBeHidden();

        // Check that file was moved
        await expectItemToNotExist(page, fileName);
        await openFolder(page, folderName);
        await expectItemToExist(page, fileName);
    });

    test("should handle complex moving", async ({ page }) => {
        // Make nested folder
        await openFolder(page, folderName);
        const nestedFolderName = await createFolder(page);
        await goBack(page);
        await expectItemToExist(page, folderName);

        // Clicking on move button should bring up move dialog
        await selectItemOption(page, fileName, "Move");

        // Go into destination, then nested, then back out
        await item(page, folderName, "#move-modal").click();
        await item(page, nestedFolderName, "#move-modal").click();
        await page.locator("#move-modal").getByText("(Go Back)").first().click();
        await expect(item(page, nestedFolderName, "#move-modal")).toBeAttached(); // Should be back out

        // Actually move file into nested
        await item(page, nestedFolderName, "#move-modal").click();
        await confirmMove(page);

        // Check that file was moved correctly
        await expectItemToNotExist(page, fileName);
        await openFolder(page, folderName);
        await expectItemToNotExist(page, fileName);
        await openFolder(page, nestedFolderName);
        await expectItemToExist(page, fileName);
    });

    test("should handle moving non-empty folder", async ({ page }) => {
        // Put a nested folder into the folder to be moved
        await openFolder(page, folderName);
        const nestedFolderName = await createFolder(page);
        await goBack(page);

        // Make the destination
        const destFolderName = await createFolder(page);

        // Move the folder with the nested folder
        await selectItemOption(page, folderName, "Move");
        await item(page, destFolderName, "#move-modal").click();
        await confirmMove(page);
        await expect(page.locator("#move-modal")).toBeHidden();

        // Folder (and its contents) should have moved with their names intact
        await pullRefresh(page);
        await expectItemToNotExist(page, folderName);
        await openFolder(page, destFolderName);
        await expectItemToExist(page, folderName);
        await openFolder(page, folderName);
        await expectItemToExist(page, nestedFolderName);
    });

    test("should not move folder into its own descendant", async ({ page }) => {
        // Make nested folder
        await openFolder(page, folderName);
        const nestedFolderName = await createFolder(page);
        await goBack(page);

        // Try to move the folder into the nested folder
        await selectItemOption(page, folderName, "Move");
        await item(page, folderName, "#move-modal").click();
        await item(page, nestedFolderName, "#move-modal").click();
        await confirmMove(page);

        // Should be rejected
        await expectToast(
            page,
            "Failed to move item: Cannot move root directory, or move a directory into itself or one of its subdirectories",
            "danger",
        );
        await page.locator("#move-modal-close").click();

        // Folder should still be where it was
        await pullRefresh(page);
        await expectItemToExist(page, folderName);
    });
});
