import { expect, test } from "../../fixtures";
import { login, pullRefresh } from "../../support/commands";
import { NFC_E_ACUTE, NFD_E_ACUTE, UNICODE_NAME } from "../constants";
import {
    createFolder,
    expectItemToExist,
    expectItemToNotExist,
    expectToast,
    renameItem,
    uploadFileNamed,
} from "../helpers";

const NEAR_LIMIT_LENGTH = 2048 - 250; // 2048 is "standard" limit; 250 is arbitrary
const TOO_LONG_LENGTH = NEAR_LIMIT_LENGTH + 500;

test.beforeEach(async ({ page, account }) => {
    await login(page, account.username, account.password);
});

test.describe("Invalid Names", () => {
    const invalidNames: [string, string][] = [
        ["", "Name cannot be empty"],
        [".", "Name cannot be '.'"],
        ["..", "Name cannot be '..'"],
        ["a/b", "Name cannot contain '/'"],
    ];

    for (const [name, message] of invalidNames) {
        test(`should reject creating a folder named '${name}'`, async ({ page }) => {
            await createFolder(page, name, false);
            await expectToast(page, message, "danger");
        });

        test(`should reject renaming to '${name}'`, async ({ page }) => {
            const folderName = await createFolder(page);

            await renameItem(page, folderName, name);
            await expectToast(page, message, "danger");

            // Original item should be untouched
            await pullRefresh(page);
            await expectItemToExist(page, folderName);
        });
    }

    test("should skip uploading a file with an invalid name", async ({ page }) => {
        await uploadFileNamed(page, "..", true);
        await expectToast(page, "Skipping '..': Name cannot be '..'", "warning");

        await pullRefresh(page);
        await expectItemToNotExist(page, "..");
    });
});

test.describe("Allowed Names", () => {
    // Names are generated in the tests, as test titles must be the same in every worker
    const allowedNames: [string, (suffix: number) => string][] = [
        [".hidden-<time>", (suffix) => `.hidden-${suffix}`],
        ["trailing-dot-<time>.", (suffix) => `trailing-dot-${suffix}.`],
        ["double  space <time>", (suffix) => `double  space ${suffix}`],
        [`it's "quoted" <time>`, (suffix) => `it's "quoted" ${suffix}`],
    ];

    for (const [label, makeName] of allowedNames) {
        test(`should handle folder named '${label}'`, async ({ page }) => {
            const name = makeName(Date.now());
            await createFolder(page, name);
            await expectItemToExist(page, name);
        });
    }

    test("should handle case-differing names in the same folder", async ({ page }) => {
        const base = `case-${Date.now()}`;
        await createFolder(page, base);
        await createFolder(page, base.toUpperCase());
        await expectItemToExist(page, base);
        await expectItemToExist(page, base.toUpperCase());
    });
});

test.describe("Unicode Names", () => {
    test("should handle folder with unicode name", async ({ page, account }) => {
        const folderName = `${UNICODE_NAME} ${Date.now()}`;
        await createFolder(page, folderName);

        // Should come back from the server correctly in a new session
        await login(page, account.username, account.password);
        await expectItemToExist(page, folderName);
    });

    test("should handle file with unicode name", async ({ page, account }) => {
        const fileName = `${UNICODE_NAME}-${Date.now()}.txt`;
        await uploadFileNamed(page, fileName);

        // Should come back from the server correctly in a new session
        await login(page, account.username, account.password);
        await expectItemToExist(page, fileName);
    });

    for (const script of ["日本語のフォルダ", "مجلد", "😀🙂😎"]) {
        test(`should handle folder named '${script}'`, async ({ page }) => {
            const folderName = `${script} ${Date.now()}`;
            await createFolder(page, folderName);
            await expectItemToExist(page, folderName);
        });
    }

    test("should treat differently-normalised names as the same name", async ({ page }) => {
        const suffix = Date.now();
        await createFolder(page, `caf${NFC_E_ACUTE} ${suffix}`);

        // Same name, but with the accent as a separate combining character
        await createFolder(page, `caf${NFD_E_ACUTE} ${suffix}`, false);
        await expectToast(page, "Folder already exists", "danger");
    });
});

test.describe("Name Length Limit", () => {
    test("should handle name just under the limit", async ({ page }) => {
        const folderName = `${Date.now()}-`.padEnd(NEAR_LIMIT_LENGTH, "a");
        await createFolder(page, folderName);
        await expectItemToExist(page, folderName);
    });

    test("should reject folder name over the limit", async ({ page }) => {
        const folderName = `${Date.now()}-`.padEnd(TOO_LONG_LENGTH, "a");
        await createFolder(page, folderName, false);
        await expectToast(page, "Failed to create folder: Name is too long", "danger");

        await pullRefresh(page);
        await expectItemToNotExist(page, folderName);
    });

    test("should reject renaming over the limit", async ({ page }) => {
        const folderName = await createFolder(page);

        await renameItem(page, folderName, `${Date.now()}-`.padEnd(TOO_LONG_LENGTH, "a"));
        await expectToast(page, "Failed to rename item: Name is too long", "danger");

        // Original item should be untouched
        await pullRefresh(page);
        await expectItemToExist(page, folderName);
    });

    test("should fail uploading a file name over the limit", async ({ page }) => {
        const fileName = `${Date.now()}-`.padEnd(TOO_LONG_LENGTH, "a") + ".txt";
        await uploadFileNamed(page, fileName, true);

        // The job should have failed
        await expect(page.getByText("1 Failed").first()).toBeAttached();

        await pullRefresh(page);
        await expectItemToNotExist(page, fileName);
    });

    test("should count the size of the encrypted name, not the characters", async ({ page }) => {
        // Far fewer characters than the ASCII case which works (600 vs. 1800), but many more bytes
        const folderName = `${Date.now()} - ${"🙂".repeat(600)}`;
        await createFolder(page, folderName, false);
        await expectToast(page, "Failed to create folder: Name is too long", "danger");
    });
});
