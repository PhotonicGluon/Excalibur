import type { Page } from "@playwright/test";

/**
 * Makes matching requests hang forever, which should trigger the client's timeout.
 *
 * Call `page.unroute(url)` afterwards to restore normal behaviour mid-test.
 *
 * @param page the page to intercept requests on
 * @param url the URL (or glob) to match
 */
export async function hang(page: Page, url: string | RegExp) {
    await page.route(url, () => {
        // Intentionally never fulfilled, continued or aborted
    });
}

/**
 * Delays matching requests before letting them through to the real server.
 *
 * @param page the page to intercept requests on
 * @param url the URL (or glob) to match
 * @param ms how long to hold the request for, in milliseconds
 */
export async function delay(page: Page, url: string | RegExp, ms: number) {
    await page.route(url, async (route) => {
        await new Promise((resolve) => setTimeout(resolve, ms));
        await route.continue().catch(() => {}); // The page may have gone away while waiting
    });
}
