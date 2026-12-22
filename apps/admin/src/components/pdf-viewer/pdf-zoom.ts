import type { Size } from "../media-viewer/zoom-model";

/**
 * The PDF viewer's zoom, kept pure so it is unit-tested without a DOM. A scale of 1 is the paper's own
 * size on screen (96 CSS px to the inch), so «۱۰۰٪» means what it means in any PDF reader.
 */

/** Follows the pane (`width`, `page`) or stays at a chosen scale. */
export type PdfZoom = "width" | "page" | number;

export const PDF_MIN_SCALE = 0.25;
export const PDF_MAX_SCALE = 4;
/** Space around the pages and between them, in CSS px. */
export const PDF_GAP = 16;

/** Where the +/- buttons stop. */
const STOPS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3, 4];

export function clampScale(scale: number): number {
    return Math.min(PDF_MAX_SCALE, Math.max(PDF_MIN_SCALE, scale));
}

/** The scale `zoom` stands for, for a page of `page` px (at 1) in a pane of `pane` px. */
export function scaleOf(zoom: PdfZoom, page: Size, pane: Size): number {
    if (typeof zoom === "number") return clampScale(zoom);
    if (pane.width <= 0 || pane.height <= 0 || page.width <= 0 || page.height <= 0) return 1;
    const width = (pane.width - PDF_GAP * 2) / page.width;
    return clampScale(zoom === "width" ? width : Math.min(width, (pane.height - PDF_GAP * 2) / page.height));
}

/** The next stop in `direction`; a stop closer than 2% counts as reached, so every press is visible. */
export function stepScale(scale: number, direction: 1 | -1): number {
    if (direction > 0) return STOPS.find((stop) => stop > scale * 1.02) ?? PDF_MAX_SCALE;
    return STOPS.findLast((stop) => stop < scale * 0.98) ?? PDF_MIN_SCALE;
}

/** Double-click: close up from a fitted page, back to the pane's width from anywhere else. */
export function toggleScale(zoom: PdfZoom, scale: number): PdfZoom {
    return typeof zoom === "number" ? "width" : clampScale(Math.max(1.5, scale * 2));
}

/** Canvas pixels per CSS px: the screen's density, lowered when a page would need more than `budget` pixels. */
export function canvasDensity(size: Size, density: number, budget: number): number {
    return Math.min(density, Math.sqrt(budget / (size.width * size.height)));
}
