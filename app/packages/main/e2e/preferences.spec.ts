import { TEST_PASSWORD } from "./constants";
import { expect, test, uniqueSuffix } from "./fixtures";
import { expectURLToInclude, gotoPreferences, login, signup } from "./support/commands";

test.describe("Check Preferences Page Contents", () => {
    test.beforeEach(async ({ page, account }) => {
        await login(page, account.username, account.password);
        await gotoPreferences(page);
    });

    test("should have basic navigation", async ({ page }) => {
        await expect(page.locator(".buttons-first-slot > .button").first()).toBeAttached(); // Back button
    });

    test("should have settings submenus", async ({ page }) => {
        await expect(page.locator("#preferences-account")).toBeAttached();
        await expect(page.locator("#preferences-data")).toBeAttached();
    });
});

test.describe("Check Account Preferences", () => {
    let oldUsername: string;
    let oldPassword: string;

    test.beforeEach(async ({ page }) => {
        oldUsername = `new-test-user-${uniqueSuffix()}`;
        oldPassword = TEST_PASSWORD;
        await signup(page, oldUsername, oldPassword);
        await gotoPreferences(page);
        await page.locator("#preferences-account").click();
        await expectURLToInclude(page, "/preferences/account");
    });

    test("should be able to change username", async ({ page }) => {
        const renamedUsername = `renamed-${uniqueSuffix()}`;

        // Fill in new username
        const usernameInput = page.locator(".mt-2 > :nth-child(1) > :nth-child(2) input");
        await usernameInput.fill(renamedUsername);
        await usernameInput.press("Enter");

        await page.locator("#save-changes-button").click();
        await expect(page.locator("ion-modal").first()).toBeAttached();
        await page.locator("ion-modal").getByLabel("Password", { exact: true }).fill(oldPassword);
        await page.locator("ion-modal ion-footer ion-button").click();
        await expect(page.locator("ion-toast[color='success']").first()).toBeAttached({ timeout: 30_000 });

        // Trying to log in with old username should fail
        await login(page, oldUsername, oldPassword, true);
        await expectURLToInclude(page, "/login");

        // Check if we can login with the new username
        await login(page, renamedUsername, oldPassword);
        await expectURLToInclude(page, "/files");
    });

    test("should be able to change password", async ({ page }) => {
        const changedPassword = `password-${Date.now()}`;

        // Fill in new password
        const passwordInput = page.locator("ion-grid").getByLabel("Password", { exact: true });
        await passwordInput.fill(changedPassword);
        await passwordInput.press("Enter");
        const confirmPasswordInput = page.locator("ion-grid").getByLabel("Confirm Password", { exact: true });
        await confirmPasswordInput.fill(changedPassword);
        await confirmPasswordInput.press("Enter");

        await page.locator("#save-changes-button").click();
        await expect(page.locator("ion-modal").first()).toBeAttached();
        await page.locator("ion-modal").getByLabel("Password", { exact: true }).fill(oldPassword);
        await page.locator("ion-modal ion-footer ion-button").click();

        await expect(page.locator("ion-toast[color='success']").first()).toBeAttached({ timeout: 30_000 });

        // Trying to log in with old password should fail
        await login(page, oldUsername, oldPassword, true);
        await expectURLToInclude(page, "/login");

        // Check if we can login with the new password
        await login(page, oldUsername, changedPassword);
        await expectURLToInclude(page, "/files");
    });
});
