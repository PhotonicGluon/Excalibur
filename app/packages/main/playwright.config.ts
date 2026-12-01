import { defineConfig, devices } from "@playwright/test";

import { CONTEXT_OPTIONS } from "./e2e/constants";

const IS_CI = process.env.CI ? true : false;

/**
 * Gets the shard to run from the `PLAYWRIGHT_SHARD` environment variable (e.g., "2/3"), if set.
 *
 * @returns the shard configuration, or `null` if all tests should be run
 */
function getShard() {
    const shard = process.env.PLAYWRIGHT_SHARD;
    if (!shard) {
        return null;
    }

    const [current, total] = shard.split("/").map(Number);
    return { current, total };
}

export default defineConfig({
    testDir: "./e2e",
    globalSetup: "./e2e/global-setup.ts",

    // Parallelisation
    fullyParallel: true,
    workers: IS_CI ? 2 : "50%",
    shard: getShard(),

    // Fail fast on CI, but give flaky tests a second chance first
    maxFailures: IS_CI ? 1 : 0,
    retries: IS_CI ? 1 : 0,

    // Timeouts
    timeout: 120_000,
    expect: { timeout: 10_000 },

    // Reporting
    reporter: IS_CI ? [["list"], ["blob"]] : [["list"], ["html", { open: "never" }]],

    use: {
        ...CONTEXT_OPTIONS,
        trace: "retain-on-failure",
        screenshot: "only-on-failure",
    },

    projects: [
        {
            name: "chromium",
            use: { ...devices["Desktop Chrome"], ...CONTEXT_OPTIONS },
        },
    ],
});
