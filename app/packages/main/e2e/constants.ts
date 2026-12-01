import type { BrowserContextOptions } from "@playwright/test";

export const BASE_URL = "http://localhost:5173";
export const SERVER_URL = "http://127.0.0.1:8989";

/** Options used for every browser context, including those created manually */
export const CONTEXT_OPTIONS: BrowserContextOptions = {
    baseURL: BASE_URL,
    // Pixel 7
    viewport: { width: 412, height: 915 },
    // Override timezone to UTC for consistent date testing
    timezoneId: "UTC",
    acceptDownloads: true,
};

/** Password used for all test accounts */
export const TEST_PASSWORD = "Password";
