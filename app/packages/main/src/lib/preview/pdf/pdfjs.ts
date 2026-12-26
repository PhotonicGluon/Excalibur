import type * as PDFJS from "pdfjs-dist";
import type * as PDFJSViewer from "pdfjs-dist/web/pdf_viewer.mjs";

export interface PDFJSModules {
    pdfjs: typeof PDFJS;
    viewer: typeof PDFJSViewer;
    /**
     * Creates a pdf.js worker.
     *
     * The caller is responsible for `destroy()`-ing it and then `terminate()`-ing the port.
     */
    createWorker: () => { worker: PDFJS.PDFWorker; port: Worker };
}

// Cache the loaded modules
let modules: Promise<PDFJSModules> | null = null;
async function importModules(): Promise<PDFJSModules> {
    // The legacy build supports more browsers than the default one
    const pdfjs = (await import("pdfjs-dist/legacy/build/pdf.mjs")) as typeof PDFJS;

    // The viewer components read this global as soon as they're imported
    (globalThis as { pdfjsLib?: typeof PDFJS }).pdfjsLib = pdfjs;
    const [viewer, { default: PDFWorkerScript }] = await Promise.all([
        import("pdfjs-dist/legacy/web/pdf_viewer.mjs") as Promise<typeof PDFJSViewer>,
        import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker"),
        import("pdfjs-dist/legacy/web/pdf_viewer.css"),
    ]);

    return {
        pdfjs,
        viewer,
        createWorker: () => {
            const port = new PDFWorkerScript();
            return { worker: pdfjs.PDFWorker.create({ port }), port };
        },
    };
}

// Main functions
/**
 * Imports pdf.js the first time it is needed.
 *
 * @returns a promise which resolves to the pdf.js modules. It rejects if this browser cannot run
 *      them, and a later call will try again.
 */
export function loadPDFJS(): Promise<PDFJSModules> {
    if (modules === null) {
        modules = importModules().catch((e) => {
            modules = null;
            throw e;
        });
    }
    return modules;
}

/**
 * @returns options to give `getDocument()` so that pdf.js finds its runtime data
 */
export function getPDFAssetOptions() {
    // Relative to the page, so that this also works under Electron's `file://`
    const base = new URL("pdfjs/", document.baseURI).href;
    return {
        cMapUrl: `${base}cmaps/`,
        cMapPacked: true,
        standardFontDataUrl: `${base}standard_fonts/`,
        wasmUrl: `${base}wasm/`,
        iccUrl: `${base}iccs/`,
    };
}
