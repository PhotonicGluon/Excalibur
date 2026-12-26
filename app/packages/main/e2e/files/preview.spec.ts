import { readFileSync } from "node:fs";

import { makePDF } from "../../src/test/make-pdf";
import { expect, test } from "../fixtures";
import { login, waitForPageTransition } from "../support/commands";
import { item, previewModal, uploadFileWithContent } from "./helpers";

/** A 1x1 PNG image */
const PNG = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
    "base64",
);

/** A 10-second test video */
const VIDEO = readFileSync(new URL("../assets/sample-video.webm", import.meta.url));

/** A 10-second test audio */
const AUDIO = readFileSync(new URL("../assets/sample-audio.ogg", import.meta.url));

test.beforeEach(async ({ page, account }) => {
    await login(page, account.username, account.password);
});

test.describe("File previews", () => {
    test("should show the text of a text file", async ({ page }) => {
        const fileName = `preview-${Date.now()}.txt`;
        await uploadFileWithContent(page, fileName, Buffer.from("Hello from the preview!\nSecond line", "utf-8"));

        await item(page, fileName).click();
        const modal = previewModal(page);
        await expect(modal.getByTestId("preview-title")).toHaveText(fileName);
        await expect(modal.getByTestId("preview-text")).toHaveText("Hello from the preview!\nSecond line");
        await expect(modal.getByTestId("preview-truncated")).toHaveCount(0);
    });

    test("should show only the start of a large text file", async ({ page }) => {
        const fileName = `preview-large-${Date.now()}.txt`;
        await uploadFileWithContent(page, fileName, Buffer.from("x".repeat(300_000), "utf-8"));

        await item(page, fileName).click();
        const modal = previewModal(page);
        await expect(modal.getByTestId("preview-truncated")).toBeVisible();
        expect((await modal.getByTestId("preview-text").textContent())!.length).toBeLessThan(300_000);
    });

    test("should not truncate text file exactly at the truncation limit", async ({ page, account }) => {
        await page.goto("/settings/operations");
        await waitForPageTransition(page);
        await page.locator("#preview-text-snippet-size").click();
        await page.locator("ion-select-popover ion-item").filter({ hasText: "16 KiB" }).click();
        await expect(page.locator("ion-select-popover")).toHaveCount(0);

        await login(page, account.username, account.password);

        const fileName = `preview-large-${Date.now()}.txt`;
        await uploadFileWithContent(page, fileName, Buffer.from("x".repeat(16384), "utf-8"));
        await item(page, fileName).click();
        const modal = previewModal(page);
        await expect(modal.getByTestId("preview-truncated")).toHaveCount(0);
    });

    test("should show an image", async ({ page }) => {
        const fileName = `preview-${Date.now()}.png`;
        await uploadFileWithContent(page, fileName, PNG);

        await item(page, fileName).click();
        const image = previewModal(page).getByTestId("preview-image");
        await expect(image).toBeVisible();
        await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1);
    });

    test("should follow the preview settings", async ({ page, account }) => {
        const imageName = `preview-${Date.now()}.png`;
        const textName = `preview-${Date.now()}.txt`;
        await uploadFileWithContent(page, imageName, PNG);
        await uploadFileWithContent(page, textName, Buffer.from("x".repeat(100 * 1024)));

        // Update settings
        await page.goto("/settings/operations");
        await waitForPageTransition(page);
        for (const [id, option] of [
            ["#preview-image-auto-load-limit", "Off (always ask)"],
            ["#preview-audio-full-load-limit", "5 MiB"],
            ["#preview-video-full-load-limit", "20 MiB"],
            ["#preview-pdf-full-load-limit", "50 MiB"],
            ["#preview-text-snippet-size", "16 KiB"],
        ]) {
            await page.locator(id).click();
            await page.locator("ion-select-popover ion-item").filter({ hasText: option }).click();
            await expect(page.locator("ion-select-popover")).toHaveCount(0);
        }

        // Full-load limits kept across reloads
        await login(page, account.username, account.password);
        await expect(item(page, imageName)).toBeVisible();

        expect(await page.evaluate(() => localStorage.getItem("CapacitorStorage.previewAudioFullLoadLimit"))).toBe(
            "5242880",
        );
        expect(await page.evaluate(() => localStorage.getItem("CapacitorStorage.previewVideoFullLoadLimit"))).toBe(
            "20971520",
        );
        expect(await page.evaluate(() => localStorage.getItem("CapacitorStorage.previewPDFFullLoadLimit"))).toBe(
            "52428800",
        );

        // Images wait for the user to ask
        await item(page, imageName).click();
        const modal = previewModal(page);
        const loadButton = modal.getByRole("button", { name: /^Load preview/ });
        await expect(loadButton).toBeVisible();
        await expect(modal.getByTestId("preview-image")).toHaveCount(0);
        await loadButton.click();
        await expect(modal.getByTestId("preview-image")).toBeVisible();
        await modal.getByRole("button", { name: "Close preview" }).click();
        await expect(modal).toHaveCount(0);

        // Text previews are shorter
        await item(page, textName).click();
        await expect(modal.getByTestId("preview-truncated")).toBeVisible();
        expect((await modal.getByTestId("preview-text").textContent())!.length).toBe(16 * 1024);
    });

    test("should stream a video and seek in it", async ({ page }) => {
        const fileName = `preview-${Date.now()}.webm`;
        await uploadFileWithContent(page, fileName, VIDEO);

        // Record the file downloads made while previewing
        const downloads: (string | null)[] = [];
        page.on("request", (request) => {
            if (request.url().includes("/files/download/")) downloads.push(request.headers()["range"] ?? null);
        });

        await item(page, fileName).click();
        const player = previewModal(page).getByTestId("preview-video-player");
        await expect(player).toBeVisible();
        const video = page.frameLocator('[data-testid="preview-video-player"]').locator("video");

        // The video loads, with its full duration
        await expect
            .poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState), { timeout: 20_000 })
            .toBeGreaterThanOrEqual(1);
        const duration = await video.evaluate((v: HTMLVideoElement) => v.duration);
        expect(duration).toBeGreaterThan(9);
        expect(duration).toBeLessThan(11);

        // Seeking near the end, then back, works
        for (const target of [duration * 0.8, 1]) {
            await video.evaluate(
                (v: HTMLVideoElement, t) =>
                    new Promise<void>((resolve, reject) => {
                        v.addEventListener("seeked", () => resolve(), { once: true });
                        v.addEventListener("error", () => reject(new Error(v.error?.message)), { once: true });
                        v.currentTime = t;
                    }),
                target,
            );
            expect(await video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeCloseTo(target, 0);
        }

        // It plays successfully
        await video.evaluate((v: HTMLVideoElement) => {
            v.muted = true;
            return v.play();
        });
        await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(1.2);

        // Only ranges of the file were fetched, never the whole file in one go
        expect(downloads.length).toBeGreaterThan(0);
        expect(downloads.every((range) => range !== null && /^bytes=\d+-\d+$/.test(range))).toBe(true);
    });

    test("should loop a streamed video when asked to", async ({ page }) => {
        const fileName = `preview-${Date.now()}.webm`;
        await uploadFileWithContent(page, fileName, VIDEO);

        await item(page, fileName).click();
        const modal = previewModal(page);
        await expect(modal.getByTestId("preview-video-player")).toBeVisible();
        const video = page.frameLocator('[data-testid="preview-video-player"]').locator("video");
        await expect
            .poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState), { timeout: 20_000 })
            .toBeGreaterThanOrEqual(1);
        expect(await video.evaluate((v: HTMLVideoElement) => v.loop)).toBe(false); // Off when a preview opens

        // Turn looping on
        const playerSrc = await modal.getByTestId("preview-video-player").getAttribute("src");
        await modal.getByRole("button", { name: "Loop video", exact: true }).click();
        await expect(modal.getByRole("button", { name: "Stop looping video", exact: true })).toBeVisible();
        await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.loop)).toBe(true);
        expect(await modal.getByTestId("preview-video-player").getAttribute("src")).toBe(playerSrc);

        // Playing past the end goes back to the start, without ending
        const duration = await video.evaluate((v: HTMLVideoElement) => v.duration);
        await video.evaluate(
            (v: HTMLVideoElement, t) =>
                new Promise<void>((resolve) => {
                    (window as unknown as { ended: boolean }).ended = false;
                    v.addEventListener("ended", () => ((window as unknown as { ended: boolean }).ended = true));
                    v.addEventListener("seeked", () => resolve(), { once: true });
                    v.currentTime = t;
                }),
            duration - 0.5,
        );
        await video.evaluate((v: HTMLVideoElement) => {
            v.muted = true;
            return v.play();
        });
        await expect
            .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 10_000 })
            .toBeLessThan(1);
        expect(await video.evaluate(() => (window as unknown as { ended: boolean }).ended)).toBe(false);

        // Turning it off again stops looping
        await modal.getByRole("button", { name: "Stop looping video", exact: true }).click();
        await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.loop)).toBe(false);
    });

    test("should stream audio", async ({ page }) => {
        const fileName = `preview-${Date.now()}.ogg`;
        await uploadFileWithContent(page, fileName, AUDIO);

        const downloads: (string | null)[] = [];
        page.on("request", (request) => {
            if (request.url().includes("/files/download/")) downloads.push(request.headers()["range"] ?? null);
        });

        await item(page, fileName).click();
        const modal = previewModal(page);
        await expect(modal.getByTestId("preview-audio-player")).toBeVisible();
        const audio = page.frameLocator('[data-testid="preview-audio-player"]').locator("audio");
        await expect
            .poll(() => audio.evaluate((a: HTMLAudioElement) => a.readyState), { timeout: 20_000 })
            .toBeGreaterThanOrEqual(1);
        const duration = await audio.evaluate((a: HTMLAudioElement) => a.duration);
        expect(duration).toBeGreaterThan(9);
        expect(duration).toBeLessThan(11);
        expect(await audio.evaluate((a: HTMLAudioElement) => [a.paused, a.currentTime])).toEqual([true, 0]);

        // Seeking works
        await audio.evaluate(
            (a: HTMLAudioElement, t) =>
                new Promise<void>((resolve) => {
                    a.addEventListener("seeked", () => resolve(), { once: true });
                    a.currentTime = t;
                }),
            duration * 0.8,
        );

        // Looping
        await modal.getByRole("button", { name: "Loop audio", exact: true }).click();
        await expect.poll(() => audio.evaluate((a: HTMLAudioElement) => a.loop)).toBe(true);
        await audio.evaluate((a: HTMLAudioElement, t) => {
            a.currentTime = t;
            a.muted = true;
            return a.play();
        }, duration - 0.5);
        await expect
            .poll(() => audio.evaluate((a: HTMLAudioElement) => a.currentTime), { timeout: 10_000 })
            .toBeLessThan(1);
        expect(await audio.evaluate((a: HTMLAudioElement) => a.paused)).toBe(false);

        // Only ranges of the file were fetched
        expect(downloads.length).toBeGreaterThan(0);
        expect(downloads.every((range) => range !== null && /^bytes=\d+-\d+$/.test(range))).toBe(true);
    });

    test("should show a large PDF without fetching all of it", async ({ page }) => {
        const fileName = `preview-${Date.now()}.pdf`;
        const pdf = Buffer.from(makePDF(5, { padding: 8_000_000 }));
        await uploadFileWithContent(page, fileName, pdf);

        // Record the file downloads made while previewing
        const statuses: number[] = [];
        let fetched = 0;
        page.on("response", (response) => {
            if (!response.url().includes("/files/download/")) return;
            statuses.push(response.status());
            const range = /^bytes=(\d+)-(\d+)$/.exec(response.request().headers()["range"] ?? "");
            fetched += range ? Number(range[2]) - Number(range[1]) + 1 : pdf.length;
        });

        await item(page, fileName).click();
        const modal = previewModal(page);
        await expect(modal.getByTestId("preview-pdf-pages")).toHaveText("/ 5");
        await expect(modal.getByText("Hello from page 1")).toBeAttached();

        // Jumping to the last page works
        const pageNumber = modal.getByRole("textbox", { name: "Page number" });
        await pageNumber.fill("5");
        await pageNumber.press("Enter");
        await expect(modal.getByText("Hello from page 5")).toBeInViewport();

        expect(statuses.length).toBeGreaterThan(0);
        expect(statuses.every((status) => status === 206)).toBe(true);
        expect(fetched).toBeLessThan(pdf.length / 2);
    });

    test("should download a PDF from its preview", async ({ page }) => {
        const fileName = `preview-${Date.now()}.pdf`;
        const pdf = Buffer.from(makePDF(1));
        await uploadFileWithContent(page, fileName, pdf);

        await item(page, fileName).click();
        const modal = previewModal(page);
        await expect(modal.getByText("Hello from page 1")).toBeAttached();

        const downloadPromise = page.waitForEvent("download");
        await modal.locator("ion-header").getByRole("button", { name: "Download", exact: true }).click();
        const download = await downloadPromise;
        expect(download.suggestedFilename()).toBe(fileName);
        expect(readFileSync(await download.path())).toEqual(pdf);
    });

    test("should switch to full screen and back", async ({ page }) => {
        const fileName = `preview-${Date.now()}.pdf`;
        await uploadFileWithContent(page, fileName, Buffer.from(makePDF(1)));

        await item(page, fileName).click();
        const modal = previewModal(page);
        const pdfPage = modal.locator(".pdfViewer .page");
        await expect(modal.getByText("Hello from page 1")).toBeAttached();
        const width = async () => (await pdfPage.boundingBox())!.width;
        const normalWidth = await width();

        // The page is refitted to the wider popup
        await modal.getByRole("button", { name: "Full screen", exact: true }).click();
        await expect.poll(width).toBeGreaterThan(normalWidth);

        await modal.getByRole("button", { name: "Exit full screen" }).click();
        await expect.poll(width).toBe(normalWidth);
    });

    test("should say that other files cannot be previewed", async ({ page }) => {
        const fileName = `preview-${Date.now()}.zip`;
        await uploadFileWithContent(page, fileName, Buffer.from("not really a zip"));

        await item(page, fileName).click();
        await expect(previewModal(page).getByTestId("preview-unavailable")).toBeVisible();
    });

    test("should download from the preview", async ({ page }) => {
        const fileName = `preview-${Date.now()}.zip`;
        await uploadFileWithContent(page, fileName, Buffer.from("download me"));

        await item(page, fileName).click();
        const downloadPromise = page.waitForEvent("download");
        await previewModal(page).locator("ion-header").getByRole("button", { name: "Download", exact: true }).click();
        const download = await downloadPromise;
        expect(download.suggestedFilename()).toBe(fileName);
        expect(await download.failure()).toBeNull();
    });

    test("should offer the actions menu, and close before acting", async ({ page }) => {
        const fileName = `preview-${Date.now()}.zip`;
        await uploadFileWithContent(page, fileName, Buffer.from("rename me"));

        await item(page, fileName).click();
        const modal = previewModal(page);
        await modal.getByRole("button", { name: "More actions" }).click();
        await expect(page.locator("ion-popover .item", { hasText: "Download" })).toHaveCount(0);
        await page.locator("ion-popover .item", { hasText: "Rename" }).click();

        await expect(modal).toHaveCount(0);
        await expect(page.locator("ion-alert")).toBeVisible();
    });

    test("should close from the close button and with Escape", async ({ page }) => {
        const fileName = `preview-${Date.now()}.zip`;
        await uploadFileWithContent(page, fileName, Buffer.from("close me"));
        const modal = previewModal(page);

        await item(page, fileName).click();
        await expect(modal).toBeVisible();
        await modal.getByRole("button", { name: "Close preview" }).click();
        await expect(modal).toHaveCount(0);

        await item(page, fileName).click();
        await expect(modal).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(modal).toHaveCount(0);
    });
});
