import { expect, test } from "../fixtures";
import { expectURLToInclude, login, onboard } from "../support/commands";

test.describe("Check Page Contents", () => {
    test("should redirect to server choice if not onboarded", async ({ page }) => {
        await page.goto("/files/");
        await expectURLToInclude(page, "/server-choice");
    });

    test("should redirect to login if onboarded but not logged in", async ({ page }) => {
        await onboard(page);
        await page.goto("/files/");
        await expectURLToInclude(page, "/login");
    });

    test("should redirect to login on reload", async ({ page, account }) => {
        await login(page, account.username, account.password);
        await page.reload();
        await expectURLToInclude(page, "/login");
    });

    test("should stay on files page if logged in", async ({ page, account }) => {
        await login(page, account.username, account.password);

        await expect(page.locator(".fab-horizontal-end")).toBeAttached(); // The "add" fab should exist
        await expect(page.locator('.breadcrumb-active > [slot=""]')).toBeAttached();
    });
});
