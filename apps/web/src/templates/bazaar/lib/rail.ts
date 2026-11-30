/**
 * Horizontal scroller math, shared by the rail arrows. Pure, so the RTL handling is tested: browsers
 * report `scrollLeft` as 0 → negative in RTL, and "forward" (the reading direction) is leftward.
 */

/** How far one arrow press scrolls: most of a viewport, keeping one card of overlap for context. */
export function railStep(viewportWidth: number): number {
    return Math.max(120, Math.round(viewportWidth * 0.85));
}

/** The signed `scrollBy` left delta for a press toward `direction` (in reading order). */
export function railScrollDelta(direction: "forward" | "back", viewportWidth: number, rtl: boolean): number {
    const magnitude = railStep(viewportWidth);
    const forward = rtl ? -magnitude : magnitude;
    return direction === "forward" ? forward : -forward;
}

/** Whether the scroller can move further back / forward (1px tolerance for sub-pixel layouts). */
export function railEdges(metrics: { scrollLeft: number; scrollWidth: number; clientWidth: number }): {
    atStart: boolean;
    atEnd: boolean;
} {
    const max = Math.max(0, metrics.scrollWidth - metrics.clientWidth);
    const position = Math.abs(metrics.scrollLeft);
    return { atStart: position <= 1, atEnd: position >= max - 1 };
}

/** Split a list into consecutive columns of `size` (the ranked list's 3-row columns). Pure. */
export function chunk<T>(items: readonly T[], size: number): T[][] {
    if (size <= 0) return [items.slice()];
    const out: T[][] = [];
    for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
    return out;
}

/** How far ahead (ms) a mouse fling projects its release velocity, and the speed cap (px/ms). */
const FLING_PROJECTION_MS = 260;
const FLING_MAX_SPEED = 4;

/**
 * Where a mouse drag-fling should glide to: the release position plus the release velocity
 * (`scrollLeft` px per ms, signed) projected a short way ahead, capped so a wild flick doesn't
 * jump the whole rail. The scroller's own bounds and snap points clamp the result.
 */
export function dragFlingTarget(scrollLeft: number, velocity: number): number {
    const speed = Math.max(-FLING_MAX_SPEED, Math.min(FLING_MAX_SPEED, Number.isFinite(velocity) ? velocity : 0));
    return scrollLeft + speed * FLING_PROJECTION_MS;
}
