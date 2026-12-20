import { createFolder, expectItemToExist, expectItemToNotExist, expectToast, watchForToast } from "./files/helpers";
import { expect, test } from "./fixtures";
import { expectURLToInclude, login, onboard, pullRefresh } from "./support/commands";
import { delay, hang } from "./support/network";

test.describe.configure({ timeout: 60_000 }); // Long timeout to actually see timeout handling

test.describe("Server choice", () => {
    test("should report a connection failure if the server hangs", async ({ page }) => {
        await page.goto("/server-choice");
        await hang(page, "**/api/well-known/version");

        await page.locator("#server-input input").fill("http://example:11111");
        await page.locator("#confirm-button").click();

        // Only shown once the 3 second timeout fires
        await expect(page.locator(".alert-wrapper")).toBeVisible({ timeout: 10_000 });
        await expect(page.locator(".alert-title")).toContainText("Connection Failure");
        await expectURLToInclude(page, "/server-choice");
    });

    test.describe("Autodetect on the same host", () => {
        const AUTODETECT_URL = "http://localhost:52419/api/well-known/version";

        test("should not autodetect if the probe returns an error status", async ({ page }) => {
            await page.route(AUTODETECT_URL, (route) => route.fulfill({ status: 404, body: "Not found" }));
            const probed = page.waitForRequest(AUTODETECT_URL);
            await page.goto("/server-choice");
            await probed;

            await page.waitForTimeout(1000); // Give a wrongly-triggered auto-confirm time to navigate
            await expectURLToInclude(page, "/server-choice");
            // (In dev the input is pre-filled with a default, so check against the autodetected value instead)
            await expect(page.locator("#server-input input")).not.toHaveValue("http://localhost");
        });

        test("should not autodetect if the probe hangs", async ({ page }) => {
            await hang(page, AUTODETECT_URL);
            await page.goto("/server-choice");

            await page.waitForTimeout(4000); // Longer than the 3 second probe timeout
            await expectURLToInclude(page, "/server-choice");
            // (In dev the input is pre-filled with a default, so check against the autodetected value instead)
            await expect(page.locator("#server-input input")).not.toHaveValue("http://localhost");
        });
    });
});

test.describe("Login", () => {
    test("should show an error if fetching the security details times out, and recover", async ({ page, account }) => {
        await onboard(page);
        await page.goto("/login");
        await hang(page, "**/api/auth/info/*");

        await page.getByLabel("Username", { exact: true }).fill(account.username);
        await page.getByLabel("Password", { exact: true }).fill(account.password);
        await page.locator("#login-button").click();

        await expect(page.locator(".alert-wrapper")).toBeVisible({ timeout: 10_000 });
        await expect(page.locator(".alert-title")).toContainText("Security Details Not Found");
        await expect(page.locator(".alert-wrapper")).toContainText("Request timeout");
        await expectURLToInclude(page, "/login");

        // Once the server responds again, the same login works
        await page.locator(".alert-button").first().click();
        await page.unroute("**/api/auth/info/*");
        await page.locator("#login-button").click();
        await expectURLToInclude(page, "/files");
    });
});

test.describe("First file listing", () => {
    test("should show the error with a retry button if loading the vault times out, and recover", async ({
        page,
        account,
    }) => {
        await onboard(page);
        await page.goto("/login");
        await hang(page, "**/api/files/all"); // The first listing needs this to build the vault index

        await page.getByLabel("Username", { exact: true }).fill(account.username);
        await page.getByLabel("Password", { exact: true }).fill(account.password);
        await page.locator("#login-button").click();
        await expectURLToInclude(page, "/files");

        // The error must stay on screen (not just flash as a toast), instead of endless skeletons
        const error = page.locator("ion-label", { hasText: "Failed to load: Request timeout" });
        await expect(error).toBeVisible({ timeout: 20_000 });
        await expect(page.locator("ion-skeleton-text")).toHaveCount(0);

        // Once the server responds again, retrying works without having to pull to refresh
        await page.unroute("**/api/files/all");
        await page.locator("ion-button", { hasText: "Retry" }).click();
        await expect(error).toHaveCount(0);
        await expect(page.locator("ion-skeleton-text")).toHaveCount(0);
    });
});

test.describe("File explorer", () => {
    // Run one after another on a single worker, so these slow tests do not add to the load of other tests
    test.describe.configure({ mode: "serial" });

    test.beforeEach(async ({ page, account }) => {
        await login(page, account.username, account.password);
        await expect(page.locator("ion-toast")).toHaveCount(0); // Clear leftover toasts from login
    });

    test("should show an error if refreshing times out, and recover afterwards", async ({ page }) => {
        const folderName = await createFolder(page);

        await hang(page, "**/api/files/list/**");
        // The toast shows up after the 5 second timeout and only lasts a moment, so watch for it from the start
        const refreshFailed = watchForToast(page, "Failed to refresh contents", "danger", 20_000);
        await pullRefresh(page);
        await refreshFailed();

        await page.unroute("**/api/files/list/**");
        await pullRefresh(page);
        await expectItemToExist(page, folderName);
    });

    test("should show an error if creating a folder times out, and not create it", async ({ page }) => {
        const folderName = `Timeout Folder ${Date.now()}`;

        await hang(page, "**/api/files/mkdir/**");
        await createFolder(page, folderName, false);
        await expectToast(page, "Failed to create folder: Request timeout", "danger");

        await page.unroute("**/api/files/mkdir/**");
        await pullRefresh(page);
        await expectItemToNotExist(page, folderName);

        // Retrying works
        await createFolder(page, folderName);
    });

    test("should tolerate a slow response that is within the timeout", async ({ page }) => {
        const folderName = await createFolder(page);

        await delay(page, "**/api/files/list/**", 1500); // Well under the 5 second limit
        await pullRefresh(page);
        await expectItemToExist(page, folderName);
        await expect(page.locator("ion-toast")).toHaveCount(0); // No error toast
    });
});
