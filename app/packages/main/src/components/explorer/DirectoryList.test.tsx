import { ComponentProps } from "react";
import { vi } from "vitest";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { IonApp } from "@ionic/react";

import { Directory, File } from "@lib/files/structures";
import { RowAlternatingColours } from "@lib/preferences/settings";

import { settingsContext } from "@components/settings/context";

import DirectoryList from "./DirectoryList";
import { NUM_PENDING_ITEMS } from "./DirectoryListRaw";
import { explorerContext } from "./context";

const files: File[] = [];
for (let i = 0; i < 10; i++) {
    let name = `Sample File ${i}.txt`;
    if (i % 2 === 1) {
        name = name.toLowerCase(); // To make sure that sorting is case insensitive
    }

    files.push({
        id: i.toString(),
        parent_id: "dir",
        name: name,
        creation_time: 1000000000 + i * 1000,
        fullpath: `/some/path/Sample File ${i}.txt`,
        size: 100000 * (i + 1) + 23456,
        type: "file",
    });
}
const directory: Directory = {
    id: "dir",
    parent_id: "root",
    name: "Sample Directory",
    creation_time: 1100000000,
    fullpath: "/some/path",
    type: "directory",
    items: [files[2]],
};
const items = [...files, directory];

/**
 * Checks whether the class list of the given element contains all of the given classes, in order.
 *
 * @param element element to check
 * @param classes space-separated list of classes
 * @returns whether the element's class list contains the classes
 */
function hasClasses(element: Element, classes: string) {
    return ` ${element.className} `.includes(` ${classes} `);
}

describe("<DirectoryList />", () => {
    const allItems = () => page.getByCss("ion-item");
    const rows = () => page.getByCss("#directory-list ion-list > ion-item");
    const statsLabels = () => page.getByCss("ion-label");
    function renderComponent(
        props = {},
        rowAlternatingColours: RowAlternatingColours = "off",
        pretendPending: boolean = false,
        listenerConnected: boolean = true,
        extraProps: Partial<ComponentProps<typeof DirectoryList>> = {},
    ) {
        const defaultProps: Directory = {
            id: "root",
            parent_id: null,
            items,
            fullpath: ".",
            name: "A Directory",
            creation_time: 1200000000,
            type: "directory",
            ...props,
        };

        return render(
            <IonApp>
                <explorerContext.Provider
                    value={{
                        path: defaultProps.fullpath,
                        onRename: () => Promise.resolve(),
                        onMove: () => Promise.resolve(),
                        onDelete: () => Promise.resolve(),
                        onDeleteMany: () => Promise.resolve(),
                        onMoveMany: () => Promise.resolve(),
                        openPreview: () => {},
                        presentAlert: () => Promise.resolve(),
                        dismissAlert: () => Promise.resolve(),
                        presentSnackbar: () => Promise.resolve(),
                        updateBlocking: () => Promise.resolve(),
                    }}
                >
                    <settingsContext.Provider
                        value={{
                            theme: "dark",
                            iconStyle: "default",
                            rowAlternatingColours,
                            fileSizeUnits: "si",
                            fileReadChunkSize: 262144,
                            concurrentUploadsLimit: 8,
                            cryptoKeyStrength: 128,
                            cryptoChunkSizeExponent: 16,
                            change: () => {},
                            save: () => Promise.resolve(),
                            checkUpdate: false,
                            checkUpdateInterval: 0,
                        }}
                    >
                        <DirectoryList
                            id="directory-list"
                            directory={pretendPending ? null : defaultProps}
                            listenerConnected={listenerConnected}
                            viewLayout="list"
                            {...extraProps}
                        />
                    </settingsContext.Provider>
                </explorerContext.Provider>
            </IonApp>,
        );
    }

    it("renders correctly", async () => {
        await renderComponent();
        await expect.element(page.getByCss("#directory-list")).toBeInTheDocument();

        // Sorting buttons should be present
        await expect.element(page.getByCss("#directory-list ion-grid").first()).toBeInTheDocument();
        await expect.element(statsLabels().filter({ hasText: "Name" }).first()).toBeInTheDocument();

        // Items should be present
        await expect.element(page.getByCss("#directory-list ion-list")).toBeInTheDocument();
        await expect.poll(() => allItems().elements().length).toBe(items.length);

        // Item count should be correct
        await expect.element(statsLabels().filter({ hasText: `${items.length} Items` })).toBeInTheDocument();

        // Items should be in the correct order
        await expect.element(allItems().nth(0)).toMatchTextContent("Sample Directory"); // First item is the directory
        for (let i = 1; i < items.length; i++) {
            let expectedString = "Sample File";
            if (i % 2 === 0) {
                expectedString = expectedString.toLowerCase();
            }

            await expect.element(allItems().nth(i)).toMatchTextContent(expectedString); // Second item onwards are files
        }

        // Row colour classes should be identical (since rowAlternatingColours is "off")
        const firstRowClasses = rows().nth(0).element().className;
        await expect.poll(() => hasClasses(rows().nth(1).element(), firstRowClasses)).toBe(true);
    });

    it("renders correctly for no items", async () => {
        await renderComponent({ items: [] });
        await expect.element(page.getByCss("#directory-list")).toBeInTheDocument();

        await expect.element(page.getByCss("#directory-list ion-list")).toBeInTheDocument();
        await expect
            .element(page.getByCss("#directory-list ion-label").filter({ hasText: "No items" }))
            .toBeInTheDocument();
        await expect.element(statsLabels().filter({ hasText: "0 Items" })).toBeInTheDocument();
    });

    it("renders correctly if has parent directory", async () => {
        await renderComponent({ fullpath: "/some/path" });
        await expect.element(page.getByCss("#directory-list")).toBeInTheDocument();

        // Items should be present
        await expect.poll(() => allItems().elements().length).toBe(items.length + 1);

        // Items should be in the correct order
        await expect.element(allItems().nth(0)).toHaveTextContent("(Go Back)"); // First item is the directory
        await expect.element(allItems().nth(1)).toMatchTextContent("Sample Directory"); // Next item is the directory
        for (let i = 2; i < items.length; i++) {
            let expectedString = "Sample File";
            if (i % 2 === 1) {
                expectedString = expectedString.toLowerCase();
            }

            await expect.element(allItems().nth(i)).toMatchTextContent(expectedString); // Third item onwards are files
        }
    });

    it("renders correctly if pending", async () => {
        await renderComponent({}, "off", true);
        await expect.element(page.getByCss("#directory-list")).toBeInTheDocument();

        await expect.element(page.getByCss("#directory-list ion-list")).toBeInTheDocument();
        await expect.poll(() => allItems().elements().length).toBe(NUM_PENDING_ITEMS);
        await expect.element(page.getByCss("#directory-list ion-skeleton-text").first()).toBeInTheDocument();
        await expect.element(statsLabels().filter({ hasText: "Items" })).not.toBeInTheDocument();
    });

    it("does not render an error if there is none", async () => {
        await renderComponent({}, "off", true);
        await expect.element(page.getByText("Failed to load", { exact: false })).not.toBeInTheDocument();
        await expect.element(page.getByRole("button", { name: "Retry" })).not.toBeInTheDocument();
    });

    it("renders the error and retry button instead of skeletons if loading failed", async () => {
        const onRetry = vi.fn();
        await renderComponent({}, "off", true, true, { error: "Request timeout", onRetry });

        await expect.element(page.getByText("Failed to load: Request timeout")).toBeInTheDocument();
        await expect.element(page.getByCss("#directory-list ion-skeleton-text")).not.toBeInTheDocument();

        await page.getByRole("button", { name: "Retry" }).click();
        expect(onRetry).toHaveBeenCalledTimes(1);
    });

    it("renders row alternating colours", async () => {
        await renderComponent({}, "normal");

        // Row colour classes should be different (since rowAlternatingColours is "normal")
        await expect.element(rows().nth(1)).toBeInTheDocument();
        const firstRowClasses = rows().nth(0).element().className;
        await expect.poll(() => hasClasses(rows().nth(1).element(), firstRowClasses)).toBe(false);
    });

    describe("Listener Icon", () => {
        it("renders listener connected icon", async () => {
            await renderComponent({}, "off", false, true);
            await expect.element(page.getByCss("#directory-list-stats")).toBeInTheDocument();
            await expect
                .element(page.getByCss("#directory-list-stats ion-icon"))
                .toHaveAttribute("aria-label", "Listener connected");
        });

        it("renders listener disconnected icon", async () => {
            await renderComponent({}, "off", false, false);
            await expect.element(page.getByCss("#directory-list-stats")).toBeInTheDocument();
            await expect
                .element(page.getByCss("#directory-list-stats ion-icon"))
                .toHaveAttribute("aria-label", "Listener disconnected");
        });
    });
});
