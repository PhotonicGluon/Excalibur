import { expect, test } from "./fixtures";

test.describe("Check Settings Page Contents", () => {
    test.beforeEach(async ({ page }) => {
        await page.goto("/settings");
    });

    test("should have basic navigation", async ({ page }) => {
        await expect(page.locator(".buttons-first-slot > .button")).toBeAttached(); // Back button
    });

    test("should have settings submenus", async ({ page }) => {
        await expect(page.locator("#settings-interface")).toBeAttached();
        await expect(page.locator("#settings-crypto")).toBeAttached();
        await expect(page.locator("#settings-update")).toBeAttached();
    });
});

test.describe("Check Theme Changing", () => {
    test.beforeEach(async ({ page }) => {
        await page.goto("/settings/interface");
    });

    test("changing to light theme should disable dark mode", async ({ page }) => {
        await page.locator(".ion-padding-horizontal > :nth-child(1) > :nth-child(2)").click();
        await page.locator("ion-select-popover ion-item").nth(1).click(); // Light mode
        await expect(page.locator("html")).not.toHaveClass(/\bion-palette-dark\b/);
    });

    test("changing to dark theme should enable dark mode", async ({ page }) => {
        await page.locator(".ion-padding-horizontal > :nth-child(1) > :nth-child(2)").click();
        await page.locator("ion-select-popover ion-item").nth(2).click(); // Dark mode
        await expect(page.locator("html")).toHaveClass(/\bion-palette-dark\b/);
    });
});
