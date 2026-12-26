import { type Download, type Page, expect } from "@playwright/test";

import { activePage, pullRefresh, waitForPageTransition } from "../support/commands";
import { TINY_SIZE } from "./constants";

export function itemSelector(name: string) {
    return `div[data-name="${name.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"]`;
}

/**
 * Gets a locator for the item with the given name.
 *
 * @param page the page to search on
 * @param name the name of the item
 * @param scope the CSS selector of the element to search within, if any
 * @returns a locator for the item
 */
export function item(page: Page, name: string, scope?: string) {
    return scope ? page.locator(`${scope} ${itemSelector(name)}`) : activePage(page).locator(itemSelector(name));
}

/**
 * Gets a locator for the file preview popup.
 *
 * @param page the page to search on
 * @returns a locator for the preview popup
 */
export function previewModal(page: Page) {
    return page.locator("ion-modal.file-preview-modal");
}

/**
 * Downloads a file by opening its preview and pressing the preview's Download button, then closes
 * the preview.
 *
 * @param page the page to act on
 * @param name the name of the file
 */
export async function downloadViaPreview(page: Page, name: string) {
    await item(page, name).click();
    const modal = previewModal(page);
    await expect(modal.getByTestId("preview-title")).toHaveText(name);
    await modal.locator("ion-header").getByRole("button", { name: "Download", exact: true }).click();
    await modal.getByRole("button", { name: "Close preview" }).click();
    await expect(modal).toHaveCount(0);
}

/**
 * Asserts that an item with the given name exists.
 *
 * @param page the page to search on
 * @param name the name of the item
 * @param scope the CSS selector of the element to search within, if any
 */
export async function expectItemToExist(page: Page, name: string, scope?: string) {
    await expect(item(page, name, scope).first()).toBeAttached();
}

/**
 * Asserts that no item with the given name exists.
 *
 * @param page the page to search on
 * @param name the name of the item
 * @param scope the CSS selector of the element to search within, if any
 */
export async function expectItemToNotExist(page: Page, name: string, scope?: string) {
    await expect(item(page, name, scope)).toHaveCount(0);
}

/**
 * Gets a locator for the files area of the active page, waiting for any page transition to finish.
 *
 * @param page the page to search on
 * @returns a locator for the files area
 */
export async function filesArea(page: Page) {
    await waitForPageTransition(page);
    return activePage(page).locator("#files-area");
}

/**
 * Gets a locator for the breadcrumbs of the current page.
 *
 * @param page the page to search on
 * @returns a locator for the breadcrumbs of the current page
 */
export async function breadcrumbs(page: Page) {
    const pathname = new URL(page.url()).pathname.replace(/^\/files\/?/, "").replace(/\/$/, "");
    const path = pathname ? decodeURIComponent(pathname) : ".";

    const visible = page.locator("ion-breadcrumbs").filter({ visible: true });
    const locator = visible.and(
        page.locator(`ion-breadcrumbs[path="${path.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"]`),
    );
    await expect(locator).toHaveCount(1);
    await expect(visible).toHaveCount(1);
    return locator;
}

/**
 * Gets a locator for the breadcrumb at the given index in the visible breadcrumbs.
 *
 * @param page the page to search on
 * @param index the index of the breadcrumb
 * @returns a locator for the breadcrumb
 */
export async function breadcrumb(page: Page, index: number) {
    return (await breadcrumbs(page)).locator("ion-breadcrumb").nth(index);
}

/**
 * Drops files with random contents onto the files area.
 *
 * @param page the page to drop the files on
 * @param files the names and sizes of the files to drop
 */
async function dropFiles(page: Page, files: { name: string; size: number; base64?: string }[]) {
    await (
        await filesArea(page)
    ).evaluate((filesAreaElement, files) => {
        const CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

        const dataTransfer = new DataTransfer();
        for (const { name, size, base64 } of files) {
            if (base64 !== undefined) {
                const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
                dataTransfer.items.add(new File([bytes], name));
                continue;
            }

            const chars = [];
            for (let i = 0; i < size; i++) {
                chars.push(CHARS.charAt(Math.floor(Math.random() * CHARS.length)));
            }
            dataTransfer.items.add(new File([chars.join("")], name, { type: "text/plain" }));
        }

        // Unlike real file drag-and-drop events, the OS synthetic drag events do not provide file
        // system entries, so we need to provide a minimal file entry for the duration of the drop.
        const originalGetAsEntry = DataTransferItem.prototype.webkitGetAsEntry;
        DataTransferItem.prototype.webkitGetAsEntry = function () {
            const file = this.getAsFile();
            if (file === null) {
                return originalGetAsEntry.call(this);
            }
            return { isFile: true, isDirectory: false, name: file.name, fullPath: `/${file.name}` } as FileSystemEntry;
        };

        try {
            for (const type of ["dragenter", "dragover", "drop"]) {
                filesAreaElement.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
            }
        } finally {
            DataTransferItem.prototype.webkitGetAsEntry = originalGetAsEntry;
        }
    }, files);
}

/**
 * Opens the folder with the given name in the files area, waiting for the navigation to complete.
 *
 * @param page the page to navigate on
 * @param name the name of the folder to open
 */
export async function openFolder(page: Page, name: string) {
    // The list can be re-rendered at time same time as the click, so keep clicking until we actually open the folder
    await expect(async () => {
        await item(page, name).click({ timeout: 3000 });
        await expect(page).toHaveURL((url) => url.href.includes(`/${encodeURIComponent(name)}`), { timeout: 3000 });
    }).toPass({ timeout: 20_000 });
    await breadcrumbs(page); // Wait for the folder's page to be shown
    await waitForPageTransition(page);
}

/**
 * Goes back to the parent folder using the "(Go Back)" item.
 *
 * @param page the page to navigate on
 */
export async function goBack(page: Page) {
    const previousURL = page.url();
    await (await filesArea(page)).getByText("(Go Back)").first().click();
    await expect(page).not.toHaveURL(previousURL);
    await breadcrumbs(page); // Wait for the parent folder's page to be shown
    await waitForPageTransition(page);
}

/**
 * Opens the context menu of the item with the given name, and selects the given option.
 *
 * @param page the page to use
 * @param name the name of the item
 * @param option the option to select from the context menu
 */
export async function selectItemOption(page: Page, name: string, option: string) {
    await item(page, name).scrollIntoViewIfNeeded(); // Make sure its visible
    await item(page, name).click({ button: "right" });
    await page.locator(".item", { hasText: option }).first().click();
}

/**
 * Confirms the move in the move dialog, once the destination folder has loaded.
 *
 * @param page the page to use
 */
export async function confirmMove(page: Page) {
    await expect(page.locator("#move-modal ion-skeleton-text")).toHaveCount(0); // Wait for destination to load
    await page.locator("#move-modal-confirm").click();
}

/**
 * Uploads a file with the given content, waiting until it is listed.
 *
 * @param page the page to upload on
 * @param fileName the name of the file
 * @param content the file's content
 */
export async function uploadFileWithContent(page: Page, fileName: string, content: Buffer) {
    await dropFiles(page, [{ name: fileName, size: content.length, base64: content.toString("base64") }]);
    await pullRefresh(page);
    await expect(item(page, fileName)).toBeAttached();
}

export async function uploadFileNamed(page: Page, fileName: string, dropOnly?: boolean, size: number = TINY_SIZE) {
    await dropFiles(page, [{ name: fileName, size }]);

    if (dropOnly) {
        return;
    }

    await pullRefresh(page);
    await expect(item(page, fileName)).toBeAttached();
}

export async function expectToast(page: Page, message: string, colour: "success" | "danger" | "warning" = "success") {
    // Checked together so that the assertion is retried as a whole if the toast is replaced
    await expect
        .poll(
            () =>
                page.locator("ion-toast").evaluateAll((toasts) =>
                    toasts.map((toast) => ({
                        className: toast.className,
                        message: (toast as HTMLElement & { message?: string }).message,
                    })),
                ),
            { message: `toast with message '${message}' and colour '${colour}'` },
        )
        .toContainEqual({ className: expect.stringContaining(`ion-color-${colour}`), message });
}

/**
 * Starts watching for a toast with the given message, for toasts that are too short-lived (or appear
 * too late) for `expectToast` to catch by polling. Start watching *before* the action that causes it.
 *
 * @param page the page to watch
 * @param message the toast message to wait for
 * @param colour the colour the toast should have
 * @param timeout how long to wait for the toast to appear, in milliseconds
 * @returns a function which resolves once the toast has been seen, and fails if it never appears
 */
export function watchForToast(
    page: Page,
    message: string,
    colour: "success" | "danger" | "warning" = "success",
    timeout: number = 10_000,
): () => Promise<void> {
    const seen = page.evaluate(
        ([expectedMessage, expectedColour, timeoutMs]) =>
            new Promise<boolean>((resolve) => {
                const deadline = Date.now() + (timeoutMs as number);
                const timer = setInterval(() => {
                    const found = [...document.querySelectorAll("ion-toast")].some(
                        (toast) =>
                            (toast as HTMLElement & { message?: string }).message === expectedMessage &&
                            toast.classList.contains(`ion-color-${expectedColour}`),
                    );
                    if (found || Date.now() > deadline) {
                        clearInterval(timer);
                        resolve(found);
                    }
                }, 20);
            }),
        [message, colour, timeout] as const,
    );
    return async () => {
        expect(await seen, `toast with message '${message}' and colour '${colour}' to appear`).toBe(true);
    };
}

export async function renameItem(page: Page, oldName: string, newName: string) {
    await selectItemOption(page, oldName, "Rename");
    await expect(page.locator(".alert-head")).toHaveText("Enter New Name");

    const input = page.locator(".alert-input-wrapper input");
    await input.click();
    await page.waitForTimeout(250); // For the focus to appear
    await input.fill(newName);
    await page.locator(".alert-button-group button", { hasText: "Rename" }).click();
    await expect(page.locator(".alert-head")).toHaveCount(0);
}

export async function createFolder(page: Page, name?: string, validate: boolean = true) {
    const folderName = name ?? `Test Folder ${Date.now()}`;

    // Clicking on create folder should have popup
    await page.locator("ion-fab").first().click();
    await page.locator("#fab-create-folder").click();
    await expect(page.locator(".alert-head")).toHaveText("Enter Folder Name");

    // Enter folder name
    const input = page.locator(".alert-input-wrapper input");
    await input.click();
    await page.waitForTimeout(100); // For the focus to appear
    if (folderName.length > 0) {
        await input.fill(folderName);
    }

    // Click create
    await page.locator(".alert-button-group button", { hasText: "Create" }).click();
    await expect(page.locator(".alert-head")).toHaveCount(0);

    if (!validate) {
        return folderName;
    }

    await pullRefresh(page);

    // Folder should have been created
    await expect(page.locator(".h-16 > ion-grid.md").first()).toBeAttached();
    await expect(item(page, folderName)).toContainText(folderName);

    // Wait for the "Folder created" toast to clear so later toast assertions cannot match it
    await expect(page.locator("ion-toast")).toHaveCount(0);

    return folderName;
}

export async function createFile(page: Page, n: number | number[], dropOnly?: boolean): Promise<string[]> {
    if (!Array.isArray(n)) {
        n = [n];
    }

    // Upload the test file
    const nameBase = `test-file-${Date.now()}`;
    const fileNames = n.map((_, i) => `${nameBase}-${i}.txt`);
    await dropFiles(
        page,
        fileNames.map((name, i) => ({ name, size: (n as number[])[i] })),
    );

    if (dropOnly) {
        return fileNames;
    }

    await pullRefresh(page);

    // File(s) should have been uploaded
    for (const fileName of fileNames) {
        await expect(item(page, fileName)).toBeAttached();
        await expect(item(page, fileName)).toContainText(fileName);
    }

    // Try downloading the files
    const downloads = new Map<string, Download>();
    const onDownload = (download: Download) => downloads.set(download.suggestedFilename(), download);
    page.on("download", onDownload);
    try {
        for (const fileName of fileNames) {
            await downloadViaPreview(page, fileName);
        }

        // If any are missing, re-attempt the download
        const missing = () => fileNames.filter((fileName) => !downloads.has(fileName));
        for (let attempt = 0; attempt < 2 && missing().length > 0; attempt++) {
            await expect
                .poll(missing, { timeout: 8000 })
                .toEqual([])
                .catch(() => {});
            for (const fileName of missing()) {
                await downloadViaPreview(page, fileName);
            }
        }
        await expect.poll(missing).toEqual([]);
        for (const download of downloads.values()) {
            expect(await download.failure()).toBeNull();
        }
    } finally {
        page.off("download", onDownload);
    }

    return fileNames;
}
