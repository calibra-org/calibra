"use client";

import { type CSSProperties, type RefObject, useEffect, useRef, useState } from "react";

/** Width of the edge fade that signals more tabs beyond the strip's visible area. */
const FADE = "28px";

interface Overflow {
    left: boolean;
    right: boolean;
}

/**
 * Physical-edge overflow of a horizontally scrolling strip. `scrollLeft` is negative under RTL in
 * every engine we support, so the magnitude is compared against the scroll range and mapped back
 * to the left / right edges through the strip's computed direction.
 */
function measureOverflow(strip: HTMLElement): Overflow {
    const range = strip.scrollWidth - strip.clientWidth;
    if (range <= 1) return { left: false, right: false };
    const offset = Math.abs(strip.scrollLeft);
    const startHidden = offset > 1;
    const endHidden = offset < range - 1;
    const rtl = getComputedStyle(strip).direction === "rtl";
    return rtl ? { left: endHidden, right: startHidden } : { left: startHidden, right: endHidden };
}

/** Mask that fades only the edges with tabs scrolled out of view, so clipped labels read as "scroll for more". */
function overflowMask({ left, right }: Overflow): CSSProperties | undefined {
    if (!left && !right) return undefined;
    const gradient = `linear-gradient(to right, ${left ? `transparent, #000 ${FADE}` : "#000"}, ${right ? `#000 calc(100% - ${FADE}), transparent` : "#000"})`;
    return { maskImage: gradient, WebkitMaskImage: gradient };
}

/**
 * A horizontally scrolling link strip (the settings rail below `xl`, the analytics report tabs):
 * returns the strip ref, the edge-fade style, and a ref for the active link that is scrolled into
 * view whenever `activeKey` changes.
 */
export function useOverflowStrip<T extends HTMLElement>(
    activeKey: string | undefined,
): { stripRef: RefObject<T | null>; activeRef: RefObject<HTMLAnchorElement | null>; style: CSSProperties | undefined } {
    const stripRef = useRef<T>(null);
    const activeRef = useRef<HTMLAnchorElement>(null);
    const [overflow, setOverflow] = useState<Overflow>({ left: false, right: false });

    useEffect(() => {
        const strip = stripRef.current;
        if (!strip) return;
        const update = () => {
            const next = measureOverflow(strip);
            setOverflow((prev) => (prev.left === next.left && prev.right === next.right ? prev : next));
        };
        update();
        strip.addEventListener("scroll", update, { passive: true });
        const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(update);
        observer?.observe(strip);
        return () => {
            strip.removeEventListener("scroll", update);
            observer?.disconnect();
        };
    }, []);

    /** Bring the active link into view when it sits outside the strip's visible area. */
    useEffect(() => {
        const link = activeRef.current;
        const strip = stripRef.current;
        if (!link || !strip || strip.scrollWidth <= strip.clientWidth) return;
        const linkBox = link.getBoundingClientRect();
        const stripBox = strip.getBoundingClientRect();
        if (linkBox.left >= stripBox.left && linkBox.right <= stripBox.right) return;
        strip.scrollBy({ left: linkBox.left - stripBox.left - (stripBox.width - linkBox.width) / 2 });
    }, [activeKey]);

    return { stripRef, activeRef, style: overflowMask(overflow) };
}
