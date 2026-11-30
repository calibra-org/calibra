"use client";

import { type RefObject, useEffect } from "react";

import { dragFlingTarget } from "../lib/rail";

/** Pixels the pointer must travel before a press becomes a drag (below it, the press stays a click). */
const DRAG_THRESHOLD = 6;

/**
 * Mouse drag-to-scroll for a horizontal scroll-snap viewport. Touch and pen already pan natively,
 * so only a primary mouse button is handled. While dragging, snapping is paused so the rail follows
 * the cursor 1:1; on release it flings along the drag's velocity with a smooth scroll that the
 * restored snap settles onto the nearest item. A drag never fires the click of the card it started
 * on, and links/images can't be picked up as native drag ghosts. RTL needs no special case:
 * `scrollLeft` moves in physical pixels both ways.
 */
export function useDragScroll(ref: RefObject<HTMLElement | null>): void {
    useEffect(() => {
        const el = ref.current;
        if (!el) return;

        let pointerId: number | null = null;
        let startX = 0;
        let startScroll = 0;
        let dragging = false;
        let suppressClick = false;
        let samples: Array<{ x: number; t: number }> = [];

        const reset = () => {
            pointerId = null;
            dragging = false;
            samples = [];
            el.style.removeProperty("scroll-snap-type");
            el.style.removeProperty("scroll-behavior");
            delete el.dataset.dragging;
        };

        const onPointerDown = (event: PointerEvent) => {
            if (event.pointerType !== "mouse" || event.button !== 0) return;
            if (el.scrollWidth <= el.clientWidth) return;
            pointerId = event.pointerId;
            startX = event.clientX;
            startScroll = el.scrollLeft;
            suppressClick = false;
            samples = [{ x: event.clientX, t: event.timeStamp }];
        };

        const onPointerMove = (event: PointerEvent) => {
            if (event.pointerId !== pointerId) return;
            const dx = event.clientX - startX;
            if (!dragging) {
                if (Math.abs(dx) < DRAG_THRESHOLD) return;
                dragging = true;
                suppressClick = true;
                el.setPointerCapture(event.pointerId);
                el.style.scrollSnapType = "none";
                el.style.scrollBehavior = "auto";
                el.dataset.dragging = "";
            }
            el.scrollLeft = startScroll - dx;
            samples.push({ x: event.clientX, t: event.timeStamp });
            if (samples.length > 6) samples.shift();
        };

        const onPointerUp = (event: PointerEvent) => {
            if (event.pointerId !== pointerId) return;
            if (!dragging) {
                reset();
                return;
            }
            const first = samples[0];
            const last = samples[samples.length - 1];
            const elapsed = first && last ? last.t - first.t : 0;
            /** px per ms, in scroll direction (dragging left scrolls forward in LTR terms). */
            const velocity = first && last && elapsed > 0 && event.timeStamp - last.t < 80 ? -(last.x - first.x) / elapsed : 0;
            const from = el.scrollLeft;
            if (el.hasPointerCapture(event.pointerId)) el.releasePointerCapture(event.pointerId);
            reset();
            const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
            /** Snap is restored first, so the smooth scroll lands on the snap point nearest the fling target. */
            el.scrollTo({ left: dragFlingTarget(from, velocity), behavior: reduced ? "auto" : "smooth" });
        };

        const onClickCapture = (event: MouseEvent) => {
            if (!suppressClick) return;
            suppressClick = false;
            event.preventDefault();
            event.stopPropagation();
        };

        const onDragStart = (event: DragEvent) => event.preventDefault();

        el.addEventListener("pointerdown", onPointerDown);
        el.addEventListener("pointermove", onPointerMove);
        el.addEventListener("pointerup", onPointerUp);
        el.addEventListener("pointercancel", onPointerUp);
        el.addEventListener("click", onClickCapture, true);
        el.addEventListener("dragstart", onDragStart);
        return () => {
            el.removeEventListener("pointerdown", onPointerDown);
            el.removeEventListener("pointermove", onPointerMove);
            el.removeEventListener("pointerup", onPointerUp);
            el.removeEventListener("pointercancel", onPointerUp);
            el.removeEventListener("click", onClickCapture, true);
            el.removeEventListener("dragstart", onDragStart);
            reset();
        };
    }, [ref]);
}
