"use client";

import { type PointerEvent as ReactPointerEvent, type RefObject, useCallback, useEffect, useRef } from "react";

import { aimEdge, isAimingAt, type Point } from "../lib/menu-aim";

/** How long (ms) a switch waits while the pointer is aiming at the panel before it re-checks. */
export const AIM_DELAY = 220;

/** Pointer samples kept: the oldest is "a moment ago", the triangle's apex. */
const TRAIL = 4;

/**
 * Menu aim for the mega menu's root rail (geometry in `lib/menu-aim.ts`). Hovering a root switches
 * the panel at once, except while the pointer is heading diagonally toward the panel: then the
 * switch waits `AIM_DELAY` and re-checks, and only happens if the pointer has come to rest on that
 * root. Reaching the panel cancels it. Touch and keyboard never go through aim (a tap or focus
 * switches immediately).
 */
export function useMenuAim({
    activeId,
    onActivate,
    railRef,
    panelRef,
}: {
    activeId: number;
    onActivate: (id: number) => void;
    railRef: RefObject<HTMLElement | null>;
    panelRef: RefObject<HTMLElement | null>;
}) {
    const trail = useRef<Point[]>([]);
    const hovered = useRef<number | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const lastChecked = useRef<Point | null>(null);
    const active = useRef(activeId);
    const activate = useRef(onActivate);
    /** The delayed re-check (assigned below, once `attempt` exists). */
    const recheck = useRef<() => void>(() => undefined);

    useEffect(() => {
        active.current = activeId;
        activate.current = onActivate;
    });

    const cancel = useCallback(() => {
        if (timer.current) clearTimeout(timer.current);
        timer.current = null;
        lastChecked.current = null;
    }, []);

    useEffect(() => cancel, [cancel]);

    const attempt = useCallback(
        (id: number) => {
            if (id === active.current) {
                cancel();
                return;
            }
            const from = trail.current[0];
            const to = trail.current.at(-1);
            const rail = railRef.current?.getBoundingClientRect();
            const panel = panelRef.current?.getBoundingClientRect();
            const resting = to !== undefined && lastChecked.current?.x === to.x && lastChecked.current?.y === to.y;
            if (from && to && rail && panel && !resting && isAimingAt(from, to, aimEdge(panel, rail))) {
                lastChecked.current = to;
                if (timer.current) clearTimeout(timer.current);
                timer.current = setTimeout(() => {
                    timer.current = null;
                    recheck.current();
                }, AIM_DELAY);
                return;
            }
            cancel();
            activate.current(id);
        },
        [cancel, panelRef, railRef],
    );

    useEffect(() => {
        recheck.current = () => {
            if (hovered.current !== null) attempt(hovered.current);
        };
    }, [attempt]);

    /** On the rail container: records the mouse trail. */
    const onRailPointerMove = useCallback((event: ReactPointerEvent) => {
        if (event.pointerType === "touch") return;
        trail.current.push({ x: event.clientX, y: event.clientY });
        if (trail.current.length > TRAIL) trail.current.shift();
    }, []);

    /** On the rail container: the pointer left (into the panel, or away) — a pending switch is dropped. */
    const onRailPointerLeave = useCallback(() => {
        hovered.current = null;
        trail.current = [];
        cancel();
    }, [cancel]);

    /** On each root row. */
    const onRowPointerEnter = useCallback(
        (id: number, event: ReactPointerEvent) => {
            if (event.pointerType === "touch") return;
            hovered.current = id;
            attempt(id);
        },
        [attempt],
    );

    return { onRailPointerMove, onRailPointerLeave, onRowPointerEnter, cancel };
}
