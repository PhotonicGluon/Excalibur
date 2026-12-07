import { type Page, expect } from "@playwright/test";

import { BASE_URL, SERVER_URL } from "../constants";

/** Local storage entries from onboarding, cached per worker (each worker is its own process) */
let onboardedStorage: { name: string; value: string }[] | null = null;

/**
 * Gets a locator for the active (i.e., not hidden) Ionic page(s). Ionic keeps previous pages mounted,
 * so elements on the active page should be looked up within this.
 *
 * @param page the page to search on
 * @returns a locator for the active Ionic page(s)
 */
export function activePage(page: Page) {
    return page.locator("ion-router-outlet > .ion-page:not(.ion-page-hidden)");
}

/**
 * Waits for any Ionic page transition to finish, such that exactly one page is active and shown.
 *
 * @param page the page to wait on
 */
export async function waitForPageTransition(page: Page) {
    await expect(activePage(page)).toHaveCount(1);
    await expect(page.locator("ion-router-outlet > .ion-page-invisible")).toHaveCount(0);
}

/**
 * Opens the ellipsis menu of the active page, and selects the given item.
 *
 * @param page the page to use
 * @param label the label of the menu item to select
 */
export async function selectMenuItem(page: Page, label: string) {
    await waitForPageTransition(page);
    await activePage(page).locator("#ellipsis-button").click();
    await page.locator("ion-popover ion-item", { hasText: label }).first().click();
}

/**
 * Asserts that the page's URL includes the given string.
 *
 * @param page the page to check
 * @param part the string that the URL should include
 */
export async function expectURLToInclude(page: Page, part: string) {
    await expect(page).toHaveURL((url) => url.href.includes(part));
}

/**
 * Asserts that the page's URL does not include the given string.
 *
 * @param page the page to check
 * @param part the string that the URL should not include
 */
export async function expectURLToNotInclude(page: Page, part: string) {
    await expect(page).toHaveURL((url) => !url.href.includes(part));
}

/**
 * Asserts that the page's URL path is exactly the given path (ignoring any trailing slash).
 *
 * @param page the page to check
 * @param path the expected (encoded) path
 */
export async function expectPathToBe(page: Page, path: string) {
    await expect(page).toHaveURL((url) => url.pathname.replace(/\/$/, "") === path.replace(/\/$/, ""));
}

/**
 * Onboards the page onto the server.
 *
 * The onboarding flow is only performed once per worker; afterwards the resulting local storage is
 * restored directly.
 *
 * @param page the page to onboard
 * @param serverURL the URL of the server to onboard onto
 */
export async function onboard(page: Page, serverURL: string = SERVER_URL) {
    if (onboardedStorage === null) {
        await page.goto("/welcome");
        await page.locator("#continue-button").click();

        await expectURLToInclude(page, "/server-choice");
        await page.locator("#server-input input").fill(serverURL);
        await page.locator("#confirm-button").click();

        await expectURLToInclude(page, "/login");
        await expect
            .poll(() => page.evaluate(() => localStorage.getItem("serverInfo")), { message: "serverInfo" })
            .not.toBeNull();

        onboardedStorage = await page.evaluate(() =>
            Object.entries(localStorage).map(([name, value]) => ({ name, value })),
        );
        return;
    }

    // Restore the local storage on a blank page of the same origin, so the app does not run first
    const blankURL = `${BASE_URL}/__blank__`;
    await page.route(blankURL, (route) => route.fulfill({ body: "<html></html>", contentType: "text/html" }));
    await page.goto(blankURL);
    await page.evaluate((entries) => {
        for (const { name, value } of entries) {
            localStorage.setItem(name, value);
        }
    }, onboardedStorage);
    await page.unroute(blankURL);
}

/**
 * Logs into the app.
 *
 * @param page the page to log in on
 * @param username the username to log in with
 * @param password the password to log in with
 * @param expectToFail whether the login is expected to fail
 * @param showMigrationBanner whether to leave the vault migration banner visible
 */
export async function login(
    page: Page,
    username: string,
    password: string,
    expectToFail?: boolean,
    showMigrationBanner?: boolean,
) {
    await onboard(page);
    await page.goto("/login");

    // Login using form
    await page.getByLabel("Username", { exact: true }).fill(username);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.locator("#login-button").click();

    if (expectToFail) {
        await expect(page.locator(".alert-title")).toContainText("Handshake Failed", { timeout: 20_000 });
        await page.locator(".alert-button").first().click();
        await expectURLToNotInclude(page, "/files");
        return;
    }

    await expectURLToInclude(page, "/files");
    await waitForPageTransition(page);
    await expect(page.locator("ion-skeleton-text")).toHaveCount(0); // Wait for things to load

    const storage = await page.evaluate(() => ({
        serverInfo: localStorage.getItem("serverInfo"),
        authInfo: localStorage.getItem("authInfo"),
        vaultInfo: localStorage.getItem("vaultInfo"),
    }));
    expect(storage.serverInfo, "serverInfo").not.toBeNull();

    // Secrets must never be persisted
    expect(storage.authInfo, "authInfo").toBeNull();
    expect(storage.vaultInfo, "vaultInfo").toBeNull();

    // Dismiss merkle migration banner
    if (!showMigrationBanner) {
        const banner = activePage(page).locator("#vault-migration-banner");
        if ((await banner.count()) > 0) {
            await banner.locator("ion-button", { hasText: "Later" }).click();
            await expect(banner).toHaveCount(0);
        }
    }
}

/**
 * Signs up a new user.
 *
 * @param page the page to sign up on
 * @param username the username of the new user
 * @param password the password of the new user
 * @param failIfExists whether to fail if the user already exists, instead of skipping the signup
 */
export async function signup(page: Page, username: string, password: string, failIfExists: boolean = true) {
    // Check if user already exists
    const response = await page.request.head(`${SERVER_URL}/api/users/check/${username}`);
    if (failIfExists) {
        expect(response.status()).toBe(404);
    }
    if (response.status() === 200) {
        return;
    }

    // Sign up
    await onboard(page);
    await page.goto("/new-user");

    // Initial checks
    await expect(page.locator("#vault-key-modal")).toBeHidden();

    // Get ACK
    const ackResponse = await page.request.get(`${SERVER_URL}/api/auth/ack`);
    const ack: string[] = await ackResponse.json();
    expect(ack).toHaveLength(24);

    // Fill in signup form
    await page.getByLabel("Username", { exact: true }).fill(username);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByLabel("Confirm Password", { exact: true }).fill(password);

    // Fill in Account Creation Key (ACK) by pasting into the first input box
    await page
        .locator("#ack-input input")
        .first()
        .evaluate((input, text) => {
            const clipboardData = new DataTransfer();
            clipboardData.setData("text/plain", text);
            input.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
        }, ack.join(" "));

    await page.locator("ion-button", { hasText: "Confirm" }).first().click();

    // Assert that the vault key dialog shows up
    await expect(page.locator("#vault-key-modal")).toBeVisible();
    await page.locator("#vault-key-modal-close").click();

    // We should have been redirected to the files page (i.e., logged in successfully)
    await expectURLToInclude(page, "/files/");

    // Wait for the "User created" toast to clear so later toast assertions cannot match it
    await expect(page.locator("ion-toast")).toHaveCount(0);
}

/**
 * Navigates to the preferences page using the ellipsis menu.
 *
 * @param page the page to navigate on
 */
export async function gotoPreferences(page: Page) {
    await selectMenuItem(page, "Preferences");
    await expectURLToInclude(page, "/preferences");
}

/**
 * Triggers a pull-to-refresh of the files list.
 *
 * @param page the page to refresh on
 */
export async function pullRefresh(page: Page) {
    await page.locator("ion-refresher").evaluate((refresher) => {
        // Manually dispatch the event that IonRefresher listens for
        const event = new CustomEvent("ionRefresh", {
            bubbles: true,
            cancelable: true,
            detail: {
                complete: () => {
                    (refresher as HTMLElement & { complete: () => void }).complete();
                },
            },
        });
        refresher.dispatchEvent(event);
    });
}
