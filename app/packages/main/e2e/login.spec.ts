import { expect, test } from "./fixtures";
import { expectURLToInclude, login, onboard } from "./support/commands";

test.describe("Check Login Page Contents", () => {
    test.beforeEach(async ({ page }) => {
        await onboard(page);
        await page.goto("/login");
    });

    test("should have basic navigation and form", async ({ page }) => {
        await expect(page.locator("#menu-button")).toBeAttached();
        await expect(page.locator("[label='Username']")).toBeAttached();
        await expect(page.locator("[label='Password']")).toBeAttached();
        await expect(page.locator("ion-checkbox")).toBeAttached();
        await expect(page.locator("#login-button")).toBeAttached();
    });

    test("should navigate to new user page", async ({ page }) => {
        await page.locator("#new-user-link").click();
        await expectURLToInclude(page, "/new-user");
    });
});

test.describe("Handle Auth Process", () => {
    test("should handle login gracefully", async ({ page, account }) => {
        await login(page, account.username, account.password);
        await expectURLToInclude(page, "/files");
    });

    test.describe("Handle Incorrect Credentials", () => {
        test.beforeEach(async ({ page }) => {
            await onboard(page);
            await page.goto("/login");
        });

        test("should show error if user does not exist", async ({ page }) => {
            await page.locator("[label='Username'] input").fill("non-existent-user");
            await page.locator("[label='Password'] input").fill("Password");
            await page.locator("#login-button").click();

            await expectURLToInclude(page, "/login"); // Did not move into files page
            await expect(page.locator(".alert-wrapper")).toBeVisible();
            await expect(page.locator(".alert-title")).toContainText("Handshake Failed");
        });

        test("should show error if password is incorrect", async ({ page, account }) => {
            await page.locator("[label='Username'] input").fill(account.username);
            await page.locator("[label='Password'] input").fill("WrongPassword");
            await page.locator("#login-button").click();

            await expectURLToInclude(page, "/login"); // Did not move into files page
            await expect(page.locator(".alert-wrapper")).toBeVisible();
            await expect(page.locator(".alert-title")).toContainText("Handshake Failed");
        });
    });
});

test.describe("Check All Inputs Filled", () => {
    test.beforeEach(async ({ page }) => {
        await onboard(page);
        await page.goto("/login");
    });

    const inputs = [
        { field: "[label='Username']", name: "username" },
        { field: "[label='Password']", name: "password" },
    ];

    for (const input of inputs) {
        test(`should show error if ${input.name} is missing`, async ({ page }) => {
            // Fill the *other* inputs, but leave current one empty
            for (const other of inputs.filter((i) => i.field !== input.field)) {
                await page.locator(`${other.field} input`).fill("some-value");
            }

            await page.locator("#login-button").click();

            await expect(page.locator("ion-alert .alert-head")).toBeVisible();
            await expect(page.locator("ion-alert .alert-head")).toContainText("Invalid Values");

            // Close alert
            await page.locator(".alert-button").first().click();
        });
    }
});
