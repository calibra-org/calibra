"use client";

import { useEffect } from "react";

import type { CarouselApi } from "#/templates/bazaar/lib/carousel-drag";

/**
 * Gives a carousel the direct drag feel (`carousel-drag.ts`). Its code is a chunk of its own, fetched
 * once the carousel is live: no page pays for it before it can be used, and until it lands the
 * carousel drags with embla's own feel.
 */
export function useDirectDrag(api: CarouselApi | undefined): void {
    useEffect(() => {
        if (!api) return;
        let live = true;
        let undo: (() => void) | undefined;
        import("#/templates/bazaar/lib/carousel-drag").then(
            ({ directDrag }) => {
                if (live) undo = directDrag(api);
            },
            () => undefined,
        );
        return () => {
            live = false;
            undo?.();
        };
    }, [api]);
}

/**
 * Loads the pictures of the slides beside the one in view. `loading="lazy"` waits until a slide is
 * already inside the clipped viewport, so a first drag would pull in an empty slide.
 */
export function warmNeighbours(api: CarouselApi): void {
    const slides = api.slideNodes();
    const at = api.selectedScrollSnap();
    for (const step of [-1, 1]) {
        const slide = slides[(at + step + slides.length) % slides.length];
        for (const image of slide?.querySelectorAll<HTMLImageElement>('img[loading="lazy"]') ?? []) image.loading = "eager";
    }
}
