"use client";

import { type RefObject, useEffect } from "react";

import { fitHeight } from "./filter-model";

/**
 * Caps a sticky panel's height to the viewport below its current top (`fitHeight`), live: on
 * scroll, resize and the sticky offset's own transition (the header's nav row collapsing). Before
 * the panel sticks it sits lower on the page, so a fixed `calc(100dvh - top)` would leave its end
 * below the fold — and with `overscroll-behavior: contain` the page would never scroll it into view.
 * One `getBoundingClientRect()` per animation frame at most; the CSS `max-height` the panel carries
 * stays as the server-rendered fallback until this runs.
 */
export function useViewportFit(ref: RefObject<HTMLElement | null>, gap = 16): void {
    useEffect(() => {
        const element = ref.current;
        if (!element) return;
        let frame = 0;
        const update = () => {
            frame = 0;
            if (element.offsetParent === null) return;
            const top = element.getBoundingClientRect().top;
            element.style.maxHeight = `${fitHeight(window.innerHeight, top, gap)}px`;
        };
        const schedule = () => {
            if (frame === 0) frame = requestAnimationFrame(update);
        };
        update();
        window.addEventListener("scroll", schedule, { passive: true });
        window.addEventListener("resize", schedule);
        document.addEventListener("transitionend", schedule, { passive: true });
        return () => {
            cancelAnimationFrame(frame);
            window.removeEventListener("scroll", schedule);
            window.removeEventListener("resize", schedule);
            document.removeEventListener("transitionend", schedule);
            element.style.maxHeight = "";
        };
    }, [ref, gap]);
}
