import type * as PDFJS from "pdfjs-dist";
import type { PDFViewer } from "pdfjs-dist/web/pdf_viewer.mjs";

/** How long to wait after a change of scale before redrawing the pages sharply, in milliseconds */
const REDRAW_DELAY = 400;
const MAX_WHEEL_DELTA = 10; // The most that one wheel event can count for
const PIXELS_PER_LINE = 16; // Roughly how many pixels a line is

/**
 * Lets the pages of a viewer be zoomed by pinching with two fingers, pinching on a trackpad, or
 * scrolling while holding Ctrl.
 *
 * @param pdfjs the loaded pdf.js module
 * @param viewer the viewer to zoom
 * @param container the viewer's scrolling container
 * @param signal an abort signal to stop listening for gestures
 */
export function attachZoomGestures(
    pdfjs: typeof PDFJS,
    viewer: PDFViewer,
    container: HTMLElement,
    signal: AbortSignal,
) {
    /**
     * The pdf.js viewer rounds scales to two decimal places. So we need to accumulate the
     * 'unapplied' zoom factor until it is big enough to matter.
     */
    let unappliedFactor = 1;

    /**
     * Changes the scale, keeping the point under the cursor in the same position.
     *
     * @param factor what to multiply the scale by
     * @param x the point's horizontal position
     * @param y the point's vertical position
     * @param pan optional pair denoting how far to also move the pages
     */
    function zoomBy(factor: number, x: number, y: number, pan?: [number, number]) {
        const scale = viewer.currentScale;
        const wantedFactor = factor * unappliedFactor; // The total zoom that we request now
        const scaleFactor = Math.round(100 * scale * wantedFactor) / (100 * scale); // Round to 2 dp
        unappliedFactor = wantedFactor / scaleFactor; // What could not be applied

        // The viewer measures from the container's offset, rather than from the screen
        const bounds = container.getBoundingClientRect();
        viewer.updateScale({
            scaleFactor,
            drawingDelay: REDRAW_DELAY,
            origin: [x - bounds.left + container.offsetLeft, y - bounds.top + container.offsetTop],
            pan,
        });
    }

    // Touchscreens
    new pdfjs.TouchManager({
        container,
        signal,
        onPinching: ([x, y]: [number, number], previousDistance: number, distance: number, dx: number, dy: number) =>
            zoomBy(distance / previousDistance, x, y, [dx, dy]),
        onPanning: (dx: number, dy: number) => container.scrollBy(-dx, -dy),
        onPinchEnd: () => {
            unappliedFactor = 1;
        },
    });

    // Trackpads and mice
    // (Note: browsers report a trackpad pinch as scrolling with Ctrl held)
    container.addEventListener(
        "wheel",
        (e) => {
            if (!e.ctrlKey) {
                return;
            }

            e.preventDefault(); // Otherwise the whole app is zoomed
            const delta = e.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? e.deltaY : e.deltaY * PIXELS_PER_LINE;
            const limited = Math.max(-MAX_WHEEL_DELTA, Math.min(delta, MAX_WHEEL_DELTA));
            zoomBy(Math.exp(-limited / 100), e.clientX, e.clientY);
        },
        { passive: false, signal },
    );
}
