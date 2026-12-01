import { test as base } from "@playwright/test";

import { CONTEXT_OPTIONS, TEST_PASSWORD } from "./constants";
import { signup } from "./support/commands";

export interface Account {
    username: string;
    password: string;
}

interface WorkerFixtures {
    account: Account;
}

export const test = base.extend<object, WorkerFixtures>({
    account: [
        async ({ browser }, use, workerInfo) => {
            const account: Account = {
                username: `test-user-${workerInfo.parallelIndex}`,
                password: TEST_PASSWORD,
            };

            const context = await browser.newContext(CONTEXT_OPTIONS);
            const page = await context.newPage();
            await signup(page, account.username, account.password, false);
            await context.close();

            await use(account);
        },
        { scope: "worker" },
    ],
});

/**
 * @returns a suffix that is unique across all parallel workers so that names do not clash.
 */
export function uniqueSuffix() {
    return `${Date.now()}-${test.info().parallelIndex}`;
}

export { expect } from "@playwright/test";
