"use client";

import { type RefObject, useEffect } from "react";

import { dragFlingTarget } from "../lib/rail";

/** Pixels the pointer must travel before a press becomes a drag (below it, the press stays a click). */
const DRAG_THRESHOLD = 6;

/** The opt-in marker for {@link useDragScrollDelegation}: any horizontal scroller carrying it can be mouse-dragged. */
export const DRAG_SCROLL_ATTRIBUTE = "data-drag-scroll";

/**
 * One mouse drag on a horizontal scroller, from the `pointerdown` that may start it. Touch and pen
 * already pan natively, so only a primary mouse button counts. While dragging, scroll snapping is
 * paused so the strip follows the cursor 1:1; on release it flings along the drag's velocity with a
 * smooth scroll that any restored snap settles onto the nearest item. A drag never fires the click
 * of the element it started on, and links/images can't be picked up as native drag ghosts. RTL
 * needs no special case: `scrollLeft` moves in physical pixels both ways.
 */
export function beginDragScroll(el: HTMLElement, down: PointerEvent): void {
    if (down.pointerType !== "mouse" || down.button !== 0) return;
    if (el.scrollWidth <= el.clientWidth) return;
    const startX = down.clientX;
    const startScroll = el.scrollLeft;
    let dragging = false;
    const samples: Array<{ x: number; t: number }> = [{ x: down.clientX, t: down.timeStamp }];
    /** Swallows the one click a finished drag would end in (the release lands on a tab or card). */
    const swallowClick = (click: MouseEvent) => {
        click.preventDefault();
        click.stopPropagation();
    };

    const onMove = (event: PointerEvent) => {
        if (event.pointerId !== down.pointerId) return;
        const dx = event.clientX - startX;
        if (!dragging) {
            if (Math.abs(dx) < DRAG_THRESHOLD) return;
            dragging = true;
            el.setPointerCapture(event.pointerId);
            el.style.scrollSnapType = "none";
            el.style.scrollBehavior = "auto";
            el.dataset.dragging = "";
            el.addEventListener("click", swallowClick, { capture: true, once: true });
        }
        el.scrollLeft = startScroll - dx;
        samples.push({ x: event.clientX, t: event.timeStamp });
        if (samples.length > 6) samples.shift();
    };

    const onDragStart = (event: DragEvent) => event.preventDefault();

    const finish = (event: PointerEvent) => {
        if (event.pointerId !== down.pointerId) return;
        el.removeEventListener("pointermove", onMove);
        el.removeEventListener("pointerup", finish);
        el.removeEventListener("pointercancel", finish);
        el.removeEventListener("dragstart", onDragStart);
        if (!dragging) return;
        const first = samples[0]!;
        const last = samples[samples.length - 1]!;
        const elapsed = last.t - first.t;
        /** px per ms, in scroll direction (the content moves opposite to the pointer). */
        const velocity = elapsed > 0 && event.timeStamp - last.t < 80 ? -(last.x - first.x) / elapsed : 0;
        const from = el.scrollLeft;
        if (el.hasPointerCapture(event.pointerId)) el.releasePointerCapture(event.pointerId);
        el.style.removeProperty("scroll-snap-type");
        el.style.removeProperty("scroll-behavior");
        delete el.dataset.dragging;
        /**
         * The click (if any) fires right after `pointerup`; disarm on the next task so a drag released
         * outside the strip (no click) can't swallow the shopper's next real click.
         */
        setTimeout(() => el.removeEventListener("click", swallowClick, { capture: true }), 0);
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        el.scrollTo({ left: dragFlingTarget(from, velocity), behavior: reduced ? "auto" : "smooth" });
    };

    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", finish);
    el.addEventListener("pointercancel", finish);
    el.addEventListener("dragstart", onDragStart);
}

/** Mouse drag-to-scroll for one scroller held in a ref (the product rails). */
export function useDragScroll(ref: RefObject<HTMLElement | null>): void {
    useEffect(() => {
        const el = ref.current;
        if (!el) return;
        const onDown = (event: PointerEvent) => beginDragScroll(el, event);
        el.addEventListener("pointerdown", onDown);
        return () => el.removeEventListener("pointerdown", onDown);
    }, [ref]);
}

/**
 * Page-wide mouse drag-to-scroll for every element marked `data-drag-scroll` (tab strips, chip rows,
 * day pickers) — one delegated listener, so server-rendered strips opt in with an attribute and no
 * client wrapper. Mounted once by the template's providers.
 */
export function useDragScrollDelegation(): void {
    useEffect(() => {
        const onDown = (event: PointerEvent) => {
            const target = event.target instanceof Element ? event.target : null;
            const el = target?.closest<HTMLElement>(`[${DRAG_SCROLL_ATTRIBUTE}]`);
            if (el) beginDragScroll(el, event);
        };
        document.addEventListener("pointerdown", onDown);
        return () => document.removeEventListener("pointerdown", onDown);
    }, []);
}
