import { expect, test } from "./fixtures";
import { expectURLToInclude, login, onboard, waitForPageTransition } from "./support/commands";

test.describe("Check Login Page Contents", () => {
    test.beforeEach(async ({ page }) => {
        await onboard(page);
        await page.goto("/login");
    });

    test("should have basic navigation and form", async ({ page }) => {
        await expect(page.locator("#menu-button")).toBeAttached();
        await expect(page.getByLabel("Username", { exact: true })).toBeAttached();
        await expect(page.getByLabel("Password", { exact: true })).toBeAttached();
        await expect(page.locator("ion-checkbox")).toBeAttached();
        await expect(page.locator("#login-button")).toBeAttached();
    });

    test("should navigate to new user page", async ({ page }) => {
        await page.locator("#new-user-link").click();
        await expectURLToInclude(page, "/new-user");
    });

    test.describe("layouts", () => {
        const viewports = [
            { name: "portrait phone", width: 412, height: 915 },
            { name: "landscape phone", width: 915, height: 412 },
            { name: "small landscape phone", width: 640, height: 360 },
            { name: "landscape tablet", width: 1280, height: 800 },
        ];

        for (const { name, width, height } of viewports) {
            test.use({ viewport: { width, height } });

            test(`should not clip the page on a ${name} (${width}x${height})`, async ({ page }, testInfo) => {
                await onboard(page);
                await page.goto("/login");
                await waitForPageTransition(page);

                // The top of the page cannot be scrolled to if clipped, so check it before scrolling
                await expect(page.getByAltText("Excalibur logo")).toBeInViewport({ ratio: 1 });
                await testInfo.attach("login", { body: await page.screenshot(), contentType: "image/png" });

                // The bottom of the page should be reachable by scrolling
                await page.locator("#new-user-link").scrollIntoViewIfNeeded();
                await expect(page.locator("#new-user-link")).toBeInViewport({ ratio: 1 });
            });
        }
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
            await page.getByLabel("Username", { exact: true }).fill("non-existent-user");
            await page.getByLabel("Password", { exact: true }).fill("Password");
            await page.locator("#login-button").click();

            await expectURLToInclude(page, "/login"); // Did not move into files page
            await expect(page.locator(".alert-wrapper")).toBeVisible();
            await expect(page.locator(".alert-title")).toContainText("Handshake Failed");
        });

        test("should show error if password is incorrect", async ({ page, account }) => {
            await page.getByLabel("Username", { exact: true }).fill(account.username);
            await page.getByLabel("Password", { exact: true }).fill("WrongPassword");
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
        { label: "Username", name: "username" },
        { label: "Password", name: "password" },
    ];

    for (const input of inputs) {
        test(`should show error if ${input.name} is missing`, async ({ page }) => {
            // Fill the *other* inputs, but leave current one empty
            for (const other of inputs.filter((i) => i.label !== input.label)) {
                await page.getByLabel(other.label, { exact: true }).fill("some-value");
            }

            await page.locator("#login-button").click();

            await expect(page.locator("ion-alert .alert-head")).toBeVisible();
            await expect(page.locator("ion-alert .alert-head")).toContainText("Invalid Values");

            // Close alert
            await page.locator(".alert-button").first().click();
        });
    }
});
