import { clampWidth, type WidthBounds } from "./column-width";

/**
 * Pointer-drag column resizing, kept out of React on purpose: a drag writes the dragged `<th>`'s
 * width and the `<table>`'s width straight to the DOM once per frame (`table-layout: fixed` takes
 * every column width from the header row, so the body follows for free) and commits to React and
 * `localStorage` once, on release. Driving it through React state re-rendered the whole list page
 * and wrote `localStorage` on every pointermove; publishing the width as a CSS variable on the
 * `<table>` restyled every cell, since custom properties inherit.
 */

/**
 * Width of a column being dragged from `startX` (where the pointer went down) to `clientX`. The
 * separator sits on the column's inline-end edge, so under RTL a drag to the left widens it.
 */
export function resolveDragWidth(startWidth: number, startX: number, clientX: number, rtl: boolean, bounds: WidthBounds): number {
    const delta = rtl ? startX - clientX : clientX - startX;
    return clampWidth(startWidth + delta, bounds);
}

export interface FrameThrottle<T> {
    /** Queue `value`; the callback runs once on the next frame with the latest queued value. */
    schedule(value: T): void;
    /** Run a pending callback now (if any) instead of waiting for the frame. */
    flush(): void;
    /** Drop a pending callback. */
    cancel(): void;
}

/**
 * Collapses any number of `schedule` calls between two frames into one `run` with the latest value
 * — pointermove fires several times a frame on high-rate mice, and only the last position paints.
 */
export function createFrameThrottle<T>(
    run: (value: T) => void,
    requestFrame: (callback: () => void) => number = (callback) => requestAnimationFrame(callback),
    cancelFrame: (handle: number) => void = (handle) => cancelAnimationFrame(handle),
): FrameThrottle<T> {
    let handle = 0;
    let pending: { value: T } | null = null;
    const fire = () => {
        handle = 0;
        const next = pending;
        pending = null;
        if (next !== null) run(next.value);
    };
    return {
        schedule(value) {
            pending = { value };
            if (handle === 0) handle = requestFrame(fire);
        },
        flush() {
            if (handle !== 0) cancelFrame(handle);
            fire();
        },
        cancel() {
            if (handle !== 0) cancelFrame(handle);
            handle = 0;
            pending = null;
        },
    };
}

/** CSS custom property every cell of a column reads its width from. */
export function columnSizeVar(columnId: string): string {
    return `--col-${columnId}-size`;
}

/** The `width` / `minWidth` value a cell of `columnId` renders with. */
export function columnWidthValue(columnId: string): string {
    return `calc(var(${columnSizeVar(columnId)}) * 1px)`;
}
