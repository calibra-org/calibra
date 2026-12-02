"use client";

import { AnimatePresence, motion, useMotionValue, useReducedMotion, useSpring } from "motion/react";
import { type ReactNode, useLayoutEffect, useRef } from "react";

import { TOOLTIP_SPRING } from "./motion-variants";
import { POINTER_OFFSET, placeTooltip } from "./tooltip-placement";

interface MapTooltipProps {
    /** Pointer screen coordinates from the latest `pointermove`. `null` hides the tooltip. */
    position: { x: number; y: number } | null;
    children: ReactNode;
}

/**
 * Floating tooltip that follows the pointer with a spring. Mounted once per map view; the
 * caller updates `position` from a single `pointermove` listener on the SVG (cheaper than 31
 * portaled tooltips and avoids the inter-path flicker that per-element tooltips show on
 * polygon borders).
 *
 * The first frame after a hide → show jumps straight to the pointer (no spring flight from the
 * previous spot or the viewport corner), and every position is flipped / clamped against the
 * viewport using the tooltip's measured size so it is never cut off at the screen edge.
 *
 * Respects `prefers-reduced-motion`: when set, the spring is bypassed and position updates
 * jump instantly.
 */
export function MapTooltip({ position, children }: MapTooltipProps) {
    const reduce = useReducedMotion();
    /**
     * Seed the values at the pointer (the parents mount this only while hovering), so even the
     * render-time style — before the layout effect measures and clamps — never starts at the
     * viewport's top-left corner.
     */
    const xRaw = useMotionValue(position === null ? 0 : position.x + POINTER_OFFSET);
    const yRaw = useMotionValue(position === null ? 0 : position.y + POINTER_OFFSET);
    const x = useSpring(xRaw, reduce ? { duration: 0 } : TOOLTIP_SPRING);
    const y = useSpring(yRaw, reduce ? { duration: 0 } : TOOLTIP_SPRING);
    const boxRef = useRef<HTMLDivElement | null>(null);
    const visibleRef = useRef(false);

    useLayoutEffect(() => {
        if (position === null) {
            visibleRef.current = false;
            return;
        }
        const box = boxRef.current;
        const size = { width: box?.offsetWidth ?? 0, height: box?.offsetHeight ?? 0 };
        const next = placeTooltip(position, size, { width: window.innerWidth, height: window.innerHeight });
        xRaw.set(next.x);
        yRaw.set(next.y);
        if (!visibleRef.current) {
            visibleRef.current = true;
            x.jump(next.x);
            y.jump(next.y);
        }
    }, [position, xRaw, yRaw, x, y]);

    return (
        <AnimatePresence>
            {position !== null ? (
                <motion.div
                    ref={boxRef}
                    key="map-tooltip"
                    style={{ x, y, position: "fixed", top: 0, left: 0, pointerEvents: "none" }}
                    initial={{ opacity: 0, scale: 0.96 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.96 }}
                    transition={{ duration: 0.12 }}
                    className="z-(--z-popover) rounded-md border bg-popover px-3 py-2 text-popover-foreground text-meta shadow-popover"
                >
                    {children}
                </motion.div>
            ) : null}
        </AnimatePresence>
    );
}
