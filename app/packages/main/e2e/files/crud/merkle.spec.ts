import { type Page } from "@playwright/test";

import { CONTEXT_OPTIONS, TEST_PASSWORD } from "../../constants";
import { expect, test, uniqueSuffix } from "../../fixtures";
import { gotoPreferences, login, signup } from "../../support/commands";
import { TINY_SIZE } from "../constants";
import {
    confirmMove,
    createFile,
    createFolder,
    expectItemToNotExist,
    expectToast,
    goBack,
    item,
    openFolder,
    selectItemOption,
} from "../helpers";

// Helper functions
async function _createTestAccount(page: Page, username: string, reduced?: boolean): Promise<string> {
    await signup(page, username, TEST_PASSWORD, false);

    // Wait for listener to connect
    await expect(page.locator("#directory-list-stats")).toBeAttached();
    await expect(page.locator("#directory-list-stats ion-icon")).toHaveAttribute("aria-label", "Listener connected");

    // Add test files
    await createFile(page, TINY_SIZE, true);
    const folderName = await createFolder(page);
    await openFolder(page, folderName);
    await createFile(page, TINY_SIZE, true); // Create file within first folder

    if (reduced) {
        await goBack(page);
        return folderName;
    }

    const newFolderName = await createFolder(page); // Creates a folder within that folder
    await openFolder(page, newFolderName);
    await createFile(page, TINY_SIZE); // Create nested file
    await goBack(page);
    await goBack(page);

    return folderName;
}

async function _migrateVault(page: Page) {
    await expect(page.locator("#vault-migration-banner")).toBeAttached();
    await page.locator("#vault-migration-banner ion-button", { hasText: "Start Now" }).click();
    await expect(page.locator("#vault-migration-banner")).toHaveCount(0);
}

async function _startMigrationThenReload(page: Page) {
    await expect(page.locator("#vault-migration-banner")).toBeAttached();
    const migrationBegun = page.waitForResponse(
        (response) => response.url().endsWith("/merkle/migrate") && response.request().method() === "POST",
    );
    await page.locator("#vault-migration-banner ion-button", { hasText: "Start Now" }).click();
    await migrationBegun;
    await page.reload(); // Immediately reload to trigger migration interruption
}

async function _verifyVault(page: Page) {
    await gotoPreferences(page);
    await page.locator("#preferences-data").click();
    await page.locator("ion-button", { hasText: "Check Now" }).first().click();
    await expect(page.locator("ion-toast").first()).toHaveClass(/\bion-color-success\b/);
}

async function _verifyItem(page: Page, itemText: string, colour: "success" | "danger") {
    await expect(page.locator("ion-toast")).toHaveCount(0); // Make sure earlier toasts cannot be mistaken for ours
    await page.locator("ion-item", { hasText: itemText }).first().click({ button: "right" });
    await page.locator("ion-popover ion-item", { hasText: "Verify" }).first().click();
    await expect(page.locator("ion-toast").first()).toHaveClass(new RegExp(`\\bion-color-${colour}\\b`));
}

// Tests
test.describe("Migration Operations", () => {
    test("should work with empty vault", async ({ page }) => {
        const USERNAME = `merkle-test-user-${uniqueSuffix()}`;
        await signup(page, USERNAME, TEST_PASSWORD, false);

        // Migrate vault to use Merkle tree validation
        await _migrateVault(page);

        await _verifyVault(page);
    });

    test("should work with filled vault", async ({ page }) => {
        await _createTestAccount(page, `merkle-test-user-${uniqueSuffix()}`);

        // Migrate vault to use Merkle tree validation
        await _migrateVault(page);

        await _verifyVault(page);
    });

    test("should recover from interruptions gracefully", async ({ page }) => {
        const USERNAME = `merkle-test-user-${uniqueSuffix()}`;
        await _createTestAccount(page, USERNAME, true);

        // Start migrating vault
        await _startMigrationThenReload(page);

        await login(page, USERNAME, TEST_PASSWORD, false, true);
        await expect(page.locator("#vault-migration-banner")).toContainText("interrupted");

        // Resume migration
        await page.locator("#vault-migration-banner ion-button", { hasText: "Resume" }).click();
        await expect(page.locator("#vault-migration-banner")).toHaveCount(0);

        await _verifyVault(page);
    });
});

test.describe("Verification Operations", () => {
    test("should verify file/folder if fully migrated", async ({ page }) => {
        const USERNAME = `merkle-test-user-${uniqueSuffix()}`;
        await _createTestAccount(page, USERNAME, true);

        // Migrate vault to use Merkle tree validation
        await _migrateVault(page);

        // Attempting to verify file should work
        await _verifyItem(page, "test-file", "success");
        await expect(page.locator("ion-toast")).toHaveCount(0); // Wait for toast to dismiss

        // Attempting to verify folder should work
        await _verifyItem(page, "Test Folder", "success");
    });

    test("should not verify file/folder if not migrated", async ({ page }) => {
        const USERNAME = `merkle-test-user-${uniqueSuffix()}`;
        await _createTestAccount(page, USERNAME, true);

        // Attempting to verify file should fail
        await _verifyItem(page, "test-file", "danger");
        await expect(page.locator("ion-toast")).toHaveCount(0); // Wait for toast to dismiss

        // Attempting to verify folder should fail
        await _verifyItem(page, "Test Folder", "danger");
    });

    test("should not verify file/folder if migration was interrupted", async ({ page }) => {
        const USERNAME = `merkle-test-user-${uniqueSuffix()}`;
        await _createTestAccount(page, USERNAME, true);

        // Start migrating vault
        await _startMigrationThenReload(page);

        await login(page, USERNAME, TEST_PASSWORD, false, true);
        await expect(page.locator("#vault-migration-banner")).toContainText("interrupted");

        // Attempting to verify file should fail
        await _verifyItem(page, "test-file", "danger");
        await expect(page.locator("ion-toast")).toHaveCount(0); // Wait for toast to dismiss

        // Attempting to verify folder should fail
        await _verifyItem(page, "Test Folder", "danger");
    });

    test.describe("CRUD", () => {
        // These tests share an account that is set up once
        test.describe.configure({ mode: "serial" });

        let USERNAME: string;
        let folderName: string;

        test.beforeAll(async ({ browser }) => {
            USERNAME = `merkle-test-user-${uniqueSuffix()}`;

            const context = await browser.newContext(CONTEXT_OPTIONS);
            const page = await context.newPage();
            folderName = await _createTestAccount(page, USERNAME);

            // Migrate vault to use Merkle tree validation
            await _migrateVault(page);
            await context.close();
        });

        test.beforeEach(async ({ page }) => {
            await login(page, USERNAME, TEST_PASSWORD, false);
        });

        test("vault should still be verified after file upload", async ({ page }) => {
            // Create file in root directory
            await createFile(page, TINY_SIZE, true);

            // Create file in subdirectory
            await openFolder(page, folderName);
            await createFile(page, TINY_SIZE, true);

            // Vault should still be verified
            await _verifyVault(page);
        });

        test("vault should still be verified after rename", async ({ page }) => {
            // Create folder in subdirectory
            await openFolder(page, folderName);
            const subfolderName = await createFolder(page);

            // Rename folder
            await item(page, subfolderName).click({ button: "right" });
            await page.locator(".item", { hasText: "Rename" }).first().click();

            const newName = `New Name ${Date.now()}`;
            const input = page.locator(".alert-input-wrapper input");
            await input.click();
            await page.waitForTimeout(250); // For the focus to appear
            await input.fill(newName);
            await page.locator(".alert-button-group button", { hasText: "Rename" }).click();
            await expect(page.locator(".alert-head")).toHaveCount(0);

            // Vault should still be verified
            await _verifyVault(page);
        });

        test("vault should still be verified after file delete (after upload)", async ({ page }) => {
            // Create file first
            let [fileName] = await createFile(page, TINY_SIZE);

            // Then delete the file
            await item(page, fileName).click({ button: "right" });
            await page.locator("ion-popover ion-item", { hasText: "Delete" }).first().click();
            await expectItemToNotExist(page, fileName);

            // Create file in subdirectory
            await openFolder(page, folderName);

            [fileName] = await createFile(page, TINY_SIZE);

            // Then delete the file
            await item(page, fileName).click({ button: "right" });
            await page.locator("ion-popover ion-item", { hasText: "Delete" }).first().click();
            await expectItemToNotExist(page, fileName);

            // Vault should still be verified
            await _verifyVault(page);
        });

        test("vault should still be verified after moving", async ({ page }) => {
            // Create file first
            const [fileName] = await createFile(page, TINY_SIZE);

            // Clicking on move button should bring up move dialog
            await selectItemOption(page, fileName, "Move");
            await item(page, folderName, "#move-modal").click();
            await confirmMove(page);
            await expect(page.locator("#move-modal")).toBeHidden();

            // Check that file was moved
            await expectItemToNotExist(page, fileName);
            await openFolder(page, folderName);
            await expect(item(page, fileName)).toBeAttached();

            // Vault should still be verified
            await _verifyVault(page);
        });

        test("vault should still be verified after a rejected name collision", async ({ page }) => {
            // Try to create a folder which already exists
            await expect(page.locator("ion-toast")).toHaveCount(0); // Clear leftover toasts
            await createFolder(page, folderName, false);
            await expectToast(page, "Folder already exists", "danger");

            // Vault should still be verified
            await _verifyVault(page);
        });
    });
});
