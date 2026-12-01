import { SERVER_URL } from "./constants";
import { expect, test } from "./fixtures";
import { expectURLToInclude } from "./support/commands";

test.describe("Check Welcome Page", () => {
    test("initial visit to index should redirect to welcome", async ({ page }) => {
        await page.goto("/");
        await expectURLToInclude(page, "/welcome");
    });

    test("completing welcome flow redirects to server choice", async ({ page }) => {
        await page.goto("/welcome");
        await page.locator("#continue-button").click();
        await expectURLToInclude(page, "/server-choice");
    });

    test("persists welcome completion state", async ({ page }) => {
        // Complete welcome
        await page.goto("/welcome");
        await page.locator("#continue-button").click();
        await expectURLToInclude(page, "/server-choice");

        // Go back to root, expecting redirection to server-choice (skipping welcome)
        await page.goto("/");
        await expectURLToInclude(page, "/server-choice");
    });
});

test.describe("Check Server Choice Page", () => {
    test.beforeEach(async ({ page }) => {
        await page.goto("/server-choice");
    });

    test("should have required elements", async ({ page }) => {
        await expect(page.locator("#settings-button")).toBeAttached();
        await expect(page.locator("#server-input")).toBeAttached();
        await expect(page.locator("#confirm-button")).toBeAttached();
    });

    test("settings button should navigate correctly", async ({ page }) => {
        await page.locator("#settings-button").click();
        await expectURLToInclude(page, "/settings");
    });

    test.describe("Check URL Validation", () => {
        const invalidURLs = ["http://", "https://", "invalid-url", "invalid-url/path"];

        for (const url of invalidURLs) {
            test(`should reject invalid URL: '${url}'`, async ({ page }) => {
                await page.locator("#server-input input").fill(url);
                await page.locator("#confirm-button").click();

                // Ionic alerts usually have a specific header class
                await expect(page.locator("ion-alert .alert-head")).toContainText("Invalid URL");

                // Dismiss alert to clean up state for next test if necessary
                await page.locator(".alert-button").first().click();
            });
        }
    });

    test.describe("Network Query Logic", () => {
        test("should query exact port if provided", async ({ page }) => {
            // Intercept request to check validity
            const url = "http://example:11111/api/well-known/version";
            await page.route(url, (route) => route.abort());
            const checkPort = page.waitForRequest(url);

            await page.locator("#server-input input").fill("http://example:11111");
            await page.locator("#confirm-button").click();

            // Explicitly wait for the network call to happen
            await checkPort;
        });

        test("should fallback to default ports if no port provided", async ({ page }) => {
            // It tries port 52419 (default) and standard port 80/443
            const defaultURL = "http://example:52419/api/well-known/version";
            const standardURL = "http://example/api/well-known/version";
            await page.route(defaultURL, (route) => route.abort());
            await page.route(standardURL, (route) => route.abort());
            const checkDefault = page.waitForRequest(defaultURL);
            const checkStandard = page.waitForRequest(standardURL);

            await page.locator("#server-input input").fill("http://example");
            await page.locator("#confirm-button").click();

            // Wait for both network calls to happen
            await Promise.all([checkDefault, checkStandard]);
        });
    });

    test("should handle valid URL and redirect to login", async ({ page }) => {
        await page.locator("#server-input input").fill(SERVER_URL);
        await page.locator("#confirm-button").click();
        await expectURLToInclude(page, "/login");
    });
});
