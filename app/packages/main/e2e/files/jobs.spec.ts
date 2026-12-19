import { expect, test } from "../fixtures";
import { login, selectMenuItem } from "../support/commands";
import { createFile, downloadViaPreview, item } from "./helpers";

test.beforeEach(async ({ page, account }) => {
    await login(page, account.username, account.password);
});

test.describe("Check Job Modal", () => {
    test("should be hidden by default", async ({ page }) => {
        await expect(page.locator("ion-modal", { hasText: "Jobs" })).toHaveCount(0);
    });

    test("should be revealable when clicked in the ellipsis menu", async ({ page }) => {
        await selectMenuItem(page, "Jobs");
        await expect(page.locator("ion-modal", { hasText: "No Jobs" }).first()).toBeAttached();
    });
});

test.describe("Check Job Cancellations", () => {
    test("should handle upload cancellations", async ({ page }) => {
        // Create a file upload task
        const fileName = (await createFile(page, 1e6, true))[0];

        // Check that the job is listed
        await page.locator("ion-modal").getByRole("button", { name: "Expand Modal" }).click();
        await expect(page.locator("ion-modal ion-content")).not.toHaveText("No active jobs");

        const jobEntry = page.locator("ion-modal ion-content").getByText(fileName);
        await expect(jobEntry).toBeAttached();

        // Cancel the job
        await page.locator(".circular-progress-bar").locator("..").click();

        await expect(page.locator("ion-modal ion-content")).toHaveText("No active jobs");
        await page.locator("ion-modal").getByRole("button", { name: "Collapse Modal" }).click();

        // FIXME: Now the file uploads way too fast because of the Crypto improvements... so the cancellation
        //        doesn't have time to take effect
        // await expect(item(page, fileName)).toHaveCount(0);
    });

    test("should handle download cancellations", async ({ page, account }) => {
        // Upload a file
        const fileName = (await createFile(page, 1e6, true))[0];
        await expect(item(page, fileName)).toBeAttached();
        await login(page, account.username, account.password); // Log in afresh to remove the upload job

        // Create a file download task
        await downloadViaPreview(page, fileName);

        // Check that the job is listed
        await page.locator("ion-modal").getByRole("button", { name: "Expand Modal" }).click();
        await expect(page.locator("ion-modal ion-content")).not.toHaveText("No active jobs");

        const jobEntry = page.locator("ion-modal ion-content").getByText(fileName);
        await expect(jobEntry).toBeAttached();

        // Cancel the job
        await page.locator(".circular-progress-bar").locator("..").click();

        await expect(page.locator("ion-modal ion-content")).toHaveText("No active jobs");
        await page.locator("ion-modal").getByRole("button", { name: "Collapse Modal" }).click();

        // FIXME: Now the file downloads way too fast because of the Crypto improvements... so the cancellation
        //        doesn't have time to take effect
        // Check that the download was not saved
    });
});
