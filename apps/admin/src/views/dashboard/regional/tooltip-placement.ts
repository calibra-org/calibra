/** Gap between the pointer and the tooltip's nearest corner. */
export const POINTER_OFFSET = 14;
/** Minimum distance kept between the tooltip and the viewport edge. */
const VIEWPORT_MARGIN = 8;

/**
 * Where to draw a `size`d tooltip for a pointer at `pointer` inside a `viewport`. The tooltip sits
 * below-and-after the pointer, flips to the other side on an axis when it would cross the viewport
 * edge, and is finally clamped so it never leaves the screen (e.g. a tooltip wider than the space
 * on either side).
 */
export function placeTooltip(
    pointer: { x: number; y: number },
    size: { width: number; height: number },
    viewport: { width: number; height: number },
): { x: number; y: number } {
    return {
        x: placeAxis(pointer.x, size.width, viewport.width),
        y: placeAxis(pointer.y, size.height, viewport.height),
    };
}

function placeAxis(pointer: number, size: number, viewport: number): number {
    let start = pointer + POINTER_OFFSET;
    if (start + size > viewport - VIEWPORT_MARGIN) start = pointer - POINTER_OFFSET - size;
    const max = viewport - VIEWPORT_MARGIN - size;
    return Math.max(VIEWPORT_MARGIN, Math.min(start, max));
}
