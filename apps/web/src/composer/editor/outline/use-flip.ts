"use client";

import { type RefObject, useLayoutEffect, useRef } from "react";

/**
 * FLIP for a list whose order changes outside a drag (toolbar move, undo, keyboard): every child
 * with `data-flip-id` that moved glides from its old place to the new one (Web Animations, the
 * `--motion-enter` easing). Reduced motion: no glide. `key` is the list's order identity; set
 * `suppressRef` right before a reorder that animated itself (a drag and drop).
 */
export function useFlip(container: RefObject<HTMLElement | null>, key: string, suppressRef: RefObject<boolean>) {
    const positions = useRef(new Map<string, number>());
    useLayoutEffect(() => {
        const node = container.current;
        if (!node) return;
        /** A drop already animated the rows into place (dnd-kit): just record where they are. */
        const reduce = suppressRef.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        suppressRef.current = false;
        const next = new Map<string, number>();
        for (const child of node.querySelectorAll<HTMLElement>("[data-flip-id]")) {
            const id = child.dataset.flipId!;
            const top = child.offsetTop;
            next.set(id, top);
            const before = positions.current.get(id);
            if (!reduce && before !== undefined && Math.abs(before - top) > 1) {
                child.animate([{ transform: `translateY(${before - top}px)` }, { transform: "translateY(0)" }], {
                    duration: 240,
                    easing: "cubic-bezier(0.16, 1, 0.3, 1)",
                });
            }
        }
        positions.current = next;
    }, [container, key, suppressRef]);
}
