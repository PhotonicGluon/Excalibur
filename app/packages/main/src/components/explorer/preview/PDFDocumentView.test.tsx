import type { PDFDocumentLoadingTask } from "pdfjs-dist";
import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";

import { PDFJSModules, loadPDFJS } from "@lib/preview/pdf/pdfjs";

import "@theme/tailwind.css";

import { makePDF } from "../../../test/make-pdf";
import PDFDocumentView from "./PDFDocumentView";

const TIMEOUT = { timeout: 10_000 };

describe("<PDFDocumentView />", () => {
    let modules: PDFJSModules;
    /** Frees the documents and workers made by a test */
    let cleanups: (() => Promise<void>)[] = [];

    beforeAll(async () => {
        // Must load all the pdf.js modules before running tests
        modules = await loadPDFJS();
    });

    afterEach(async () => {
        await Promise.all(cleanups.map((cleanup) => cleanup()));
        cleanups = [];
    });

    async function openPDF(data: Uint8Array) {
        const { worker, port } = modules.createWorker();
        const task: PDFDocumentLoadingTask = modules.pdfjs.getDocument({ data, worker });
        cleanups.push(async () => {
            await task.destroy();
            worker.destroy();
            port.terminate();
        });
        return await task.promise;
    }

    /** The view fills its parent, so it needs one with a size */
    const view = (document: Awaited<ReturnType<typeof openPDF>>, width: number = 600) => (
        <div style={{ width, height: 500 }}>
            <PDFDocumentView modules={modules} document={document} />
        </div>
    );

    const container = () => page.getByTestId("preview-pdf").element() as HTMLElement;
    const pages = () => Array.from(container().querySelectorAll<HTMLElement>(".pdfViewer .page"));
    const pageWidth = () => pages()[0]?.offsetWidth ?? 0;
    const pageInput = () => page.getByRole("textbox", { name: "Page number" });

    /** Renders a PDF and waits for its first page to be drawn */
    async function renderPDF(data: Uint8Array) {
        const document = await openPDF(data);
        const screen = await render(view(document));
        await expect.element(page.getByText("Hello from page 1"), TIMEOUT).toBeInTheDocument();
        return { document, screen };
    }

    it("shows the pages and the page count", async () => {
        await renderPDF(makePDF(3));

        expect(pages()).toHaveLength(3);
        await expect.element(page.getByTestId("preview-pdf-pages")).toHaveTextContent("/ 3");
        await expect.element(pageInput()).toHaveValue("1");
    });

    it("fits the pages to the width at first", async () => {
        await renderPDF(makePDF(1));

        // pdf.js leaves some room for a scrollbar
        await expect.poll(pageWidth).toBeGreaterThan(container().clientWidth - 60);
        expect(pageWidth()).toBeLessThanOrEqual(container().clientWidth);
    });

    it("zooms in and out, and fits the width again", async () => {
        await renderPDF(makePDF(1));
        const fitted = pageWidth();

        await page.getByRole("button", { name: "Zoom in" }).click();
        await expect.poll(pageWidth).toBeGreaterThan(fitted);

        await page.getByRole("button", { name: "Zoom out" }).click();
        await page.getByRole("button", { name: "Zoom out" }).click();
        await expect.poll(pageWidth).toBeLessThan(fitted);

        await page.getByRole("button", { name: "Fit width" }).click();
        await expect.poll(pageWidth).toBe(fitted);
    });

    it("refits the pages when resized", async () => {
        const { document, screen } = await renderPDF(makePDF(1));
        const fitted = pageWidth();

        await screen.rerender(view(document, 400));

        await expect.poll(pageWidth).toBeLessThan(fitted);
        expect(pageWidth()).toBeLessThanOrEqual(container().clientWidth);
    });

    it("keeps a chosen zoom when resized", async () => {
        const { document, screen } = await renderPDF(makePDF(1));
        const fitted = pageWidth();
        await page.getByRole("button", { name: "Zoom in" }).click();
        await expect.poll(pageWidth).toBeGreaterThan(fitted);
        const zoomed = pageWidth();

        await screen.rerender(view(document, 400));

        await expect.poll(() => container().clientWidth).toBe(400);
        // Give the resize observer a chance to run
        await new Promise((resolve) => setTimeout(resolve, 200));
        expect(pageWidth()).toBe(zoomed);
    });

    it("shows the number of the page scrolled to", async () => {
        await renderPDF(makePDF(3));

        container().scrollTop = container().scrollHeight;

        await expect.element(pageInput()).toHaveValue("3");
    });

    it("jumps to a typed page number", async () => {
        await renderPDF(makePDF(5));

        await pageInput().fill("4");
        await userEvent.keyboard("{Enter}");

        await expect.element(page.getByText("Hello from page 4"), TIMEOUT).toBeInTheDocument();
        await expect.element(pageInput()).toHaveValue("4");
        expect(container().scrollTop).toBeGreaterThan(0);
    });

    it("jumps when the page number input loses focus", async () => {
        await renderPDF(makePDF(5));

        await pageInput().fill("2");
        await userEvent.tab();

        await expect.poll(() => container().scrollTop).toBeGreaterThan(0);
        await expect.element(pageInput()).toHaveValue("2");
    });

    it.each([
        ["99", "3"],
        ["0", "1"],
        ["abc", "1"],
    ])("shows a valid page number after %s is typed", async (typed, shown) => {
        await renderPDF(makePDF(3));

        await pageInput().fill(typed);
        await userEvent.keyboard("{Enter}");

        await expect.element(pageInput()).toHaveValue(shown);
    });

    it("disables links to websites", async () => {
        await renderPDF(makePDF(1, { link: "https://example.com/" }));
        const link = () => container().querySelector<HTMLAnchorElement>(".annotationLayer a");

        await expect.poll(link, TIMEOUT).not.toBeNull();

        expect(link()!.getAttribute("href")).toBe("");
        expect(link()!.title).toBe("Disabled: https://example.com/");
    });
});
