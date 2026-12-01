import { defineConfig, devices } from "@playwright/test";

import { CONTEXT_OPTIONS } from "./e2e/constants";

export default defineConfig({
    testDir: "./e2e",
    globalSetup: "./e2e/global-setup.ts",

    // Parallelisation
    fullyParallel: true,
    workers: "50%",

    // Timeouts
    timeout: 120_000,
    expect: { timeout: 10_000 },

    // Reporting
    reporter: [["list"], ["html", { open: "never" }]],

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
