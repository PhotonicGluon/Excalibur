import { TEST_PASSWORD } from "./constants";
import { expect, test, uniqueSuffix } from "./fixtures";
import { onboard, signup } from "./support/commands";

test.describe("New User Page", () => {
    test("should have basic elements", async ({ page }) => {
        await onboard(page);
        await page.goto("/new-user");

        await expect(page.locator(".buttons-first-slot > .button")).toBeAttached(); // Back button
        await expect(page.getByLabel("Username", { exact: true })).toBeAttached();
        await expect(page.getByLabel("Password", { exact: true })).toBeAttached();
        await expect(page.getByLabel("Confirm Password", { exact: true })).toBeAttached();
        await expect(page.locator("#ack-input input")).toHaveCount(24);
    });

    test("should handle initial signup gracefully", async ({ page }) => {
        await signup(page, `new-test-user-${uniqueSuffix()}`, `${TEST_PASSWORD}123`);
    });
});
