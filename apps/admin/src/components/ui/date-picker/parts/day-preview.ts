/**
 * Hover-preview painting for the within-mode {@link DayGrid}. Between the first and second click
 * the grid shows a translucent band from the anchor day to the day under the cursor. Driving that
 * band through React state re-rendered the whole picker (and re-evaluated react-day-picker's
 * modifiers for every cell through the Jalali date lib) on each mouse move, so the band is
 * painted straight onto the day cells as data attributes instead; the matching classes live in
 * {@link DAY_GRID_PREVIEW_CLASS_NAMES}.
 *
 * Day keys are react-day-picker's `data-day` values: the active calendar's `yyyy-MM-dd` with
 * zero-padded ASCII digits, so plain string comparison orders them chronologically in both
 * Gregorian and Jalali.
 */

export const PREVIEW_START_ATTR = "data-preview-start";
export const PREVIEW_MIDDLE_ATTR = "data-preview-middle";
export const PREVIEW_END_ATTR = "data-preview-end";

export interface PreviewMarks {
    /** Earlier end of the band (rounded start cap). */
    start: boolean;
    /** Strictly between the two ends (square, joins neighbours into one strip). */
    middle: boolean;
    /** Later end of the band (rounded end cap). Both flags are set when the band is one day wide. */
    end: boolean;
}

const NO_MARKS: PreviewMarks = { start: false, middle: false, end: false };

/**
 * Which part of the preview band `day` falls in, given the staged `anchor` and the hovered day.
 * Mirrors the former `previewStart` / `previewMiddle` / `previewEnd` modifier matchers.
 */
export function previewMarksFor(day: string, anchor: string | null, hovered: string | null): PreviewMarks {
    if (anchor === null || hovered === null) return NO_MARKS;
    const from = anchor <= hovered ? anchor : hovered;
    const to = anchor <= hovered ? hovered : anchor;
    if (day < from || day > to) return NO_MARKS;
    return { start: day === from, middle: day !== from && day !== to, end: day === to };
}

function setFlag(cell: Element, name: string, on: boolean): void {
    if (cell.hasAttribute(name) === on) return;
    if (on) cell.setAttribute(name, "");
    else cell.removeAttribute(name);
}

/**
 * Writes the preview marks onto every day cell under `root`. Outside, hidden and disabled cells
 * never carry a band (their classes force a transparent background anyway). Attributes are only
 * touched when they change, so repainting the same band costs no style invalidation.
 */
export function paintPreview(root: ParentNode, anchor: string | null, hovered: string | null): void {
    for (const cell of root.querySelectorAll<HTMLElement>("[data-day]")) {
        const day = cell.dataset.day;
        const inert =
            day === undefined ||
            cell.hasAttribute("data-outside") ||
            cell.hasAttribute("data-hidden") ||
            cell.hasAttribute("data-disabled");
        const marks = inert ? NO_MARKS : previewMarksFor(day, anchor, hovered);
        setFlag(cell, PREVIEW_START_ATTR, marks.start);
        setFlag(cell, PREVIEW_MIDDLE_ATTR, marks.middle);
        setFlag(cell, PREVIEW_END_ATTR, marks.end);
    }
}

export interface FrameScheduler {
    /** Runs `task` on the next animation frame; repeated calls before then collapse into one run of the latest task. */
    schedule: (task: () => void) => void;
    /** Drops a pending run, if any. */
    cancel: () => void;
}

/**
 * Coalesces bursts of pointer events (a `mouseleave` + `mouseenter` pair per cell crossed) into a
 * single DOM write per frame.
 */
export function createFrameScheduler(
    requestFrame: (callback: () => void) => number = (callback) => window.requestAnimationFrame(callback),
    cancelFrame: (handle: number) => void = (handle) => window.cancelAnimationFrame(handle),
): FrameScheduler {
    let handle: number | null = null;
    let pending: (() => void) | null = null;
    return {
        schedule(task) {
            pending = task;
            if (handle !== null) return;
            handle = requestFrame(() => {
                handle = null;
                const run = pending;
                pending = null;
                run?.();
            });
        },
        cancel() {
            if (handle !== null) cancelFrame(handle);
            handle = null;
            pending = null;
        },
    };
}
