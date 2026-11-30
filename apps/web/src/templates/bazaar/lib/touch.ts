/**
 * Pure touch rules for the bazaar's native feel (tested in `touch.test.ts`).
 *
 * The screen edges belong to the platform: iOS Safari and Android both start "back" from an
 * edge-start horizontal swipe. A carousel or rail that also starts dragging there moves its slides
 * at the same time as the page slides away, which reads as broken. Drag handlers ask
 * {@link startsAtScreenEdge} and stand aside.
 */

/** Width (CSS px) of the strip along each side edge that the system back gesture owns. */
export const EDGE_GESTURE_ZONE = 24;

/** Whether a touch at `clientX` landed in either side's edge strip of a `viewportWidth` wide screen. */
export function startsAtScreenEdge(clientX: number, viewportWidth: number, zone: number = EDGE_GESTURE_ZONE): boolean {
    if (!Number.isFinite(clientX) || !Number.isFinite(viewportWidth) || viewportWidth <= 0) return false;
    return clientX < zone || clientX > viewportWidth - zone;
}

/** The first touch point's `clientX` of a touch or pointer event, or `null` for a mouse / no point. */
export function touchStartX(event: {
    type?: string;
    touches?: ArrayLike<{ clientX: number }>;
    pointerType?: string;
    clientX?: number;
}): number | null {
    if (event.touches && event.touches.length > 0) return event.touches[0]!.clientX;
    if (event.pointerType && event.pointerType !== "mouse" && typeof event.clientX === "number") return event.clientX;
    return null;
}

/**
 * Embla's `watchDrag` predicate: a drag may start anywhere except in an edge strip (touch only; a
 * mouse drag is never a system gesture). Pass `extra` to combine with another condition.
 */
export function edgeSafeWatchDrag(extra?: () => boolean) {
    return (_api: unknown, event: MouseEvent | TouchEvent): boolean => {
        const x = touchStartX(event as unknown as Parameters<typeof touchStartX>[0]);
        if (x !== null && typeof window !== "undefined" && startsAtScreenEdge(x, window.innerWidth)) return false;
        return extra ? extra() : true;
    };
}

/**
 * How far the on-screen keyboard overlaps the layout viewport, from the visual viewport's size and
 * offset (0 when it is closed or the browser already resized the layout for it). Rounded, never
 * negative; sub-40px differences (URL bar collapsing) don't count as a keyboard.
 */
export function keyboardInset(layoutHeight: number, visualHeight: number, visualOffsetTop: number): number {
    const overlap = Math.round(layoutHeight - visualHeight - visualOffsetTop);
    return overlap >= 40 ? overlap : 0;
}
