"use client";

import {
    type Announcements,
    type DragMoveEvent,
    type DragStartEvent,
    MouseSensor,
    type ScreenReaderInstructions,
    TouchSensor,
    useSensor,
    useSensors,
} from "@dnd-kit/core";
import { useTranslations } from "next-intl";
import { type RefObject, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";

import type { ColumnMoveTarget } from "./column-drag-handle-context";
import { ColumnMotion, reorderMovable, resolveKeyboardMove } from "./column-motion";

interface UseColumnReorderOptions {
    /** Full display order (pinned + hidden ids included). */
    order: readonly string[];
    /** Visible, unpinned ids in display order — the only columns that move. */
    movable: readonly string[];
    /** Commits a new full order. `undefined` disables reordering. */
    onOrderChange: ((next: string[]) => void) | undefined;
    /** The grid's horizontal scroll container. */
    scrollRef: RefObject<HTMLElement | null>;
}

const MOVE_KEYS: ReadonlySet<string> = new Set(["ArrowLeft", "ArrowRight", "Home", "End"]);

/** A menu move is the keyboard move with the same name, so both paths share the RTL arithmetic. */
const MENU_MOVE_KEYS: Record<ColumnMoveTarget, string> = {
    left: "ArrowLeft",
    right: "ArrowRight",
    start: "Home",
    end: "End",
};

interface PendingFlip {
    before: Map<string, number>;
    focusId: string | null;
}

/**
 * Wires whole-column reordering for one grid: the dnd-kit sensors + handlers (which drive the
 * imperative {@link ColumnMotion} engine instead of React state), `Alt+Shift+←/→/Home/End` keyboard
 * moves, the FLIP once the new order has rendered, and the screen-reader announcements.
 *
 * Nothing here sets state while a pointer drag is in flight, so the body rows never re-render
 * mid-drag — the only React work is one render with the committed order on drop.
 */
export function useColumnReorder({ order, movable, onOrderChange, scrollRef }: UseColumnReorderOptions) {
    const t = useTranslations("DataGrid.columns");
    const grid = useId();
    const styleRef = useRef<HTMLStyleElement>(null);
    const wrapperRef = useRef<HTMLDivElement>(null);
    const indicatorRef = useRef<HTMLDivElement>(null);
    const [motion] = useState(() => new ColumnMotion(grid, styleRef, wrapperRef, indicatorRef));
    useEffect(() => () => motion.dispose(), [motion]);

    const [announcement, setAnnouncement] = useState("");
    const pendingFlip = useRef<PendingFlip | null>(null);
    const lastDragEnd = useRef(0);

    /** Latest inputs for the stable handlers below, so the DndContext props never change identity. */
    const latest = useRef({ order, movable, onOrderChange });
    useLayoutEffect(() => {
        latest.current = { order, movable, onOrderChange };
    });

    const labelOf = useCallback((id: string) => {
        const th = wrapperRef.current?.querySelector<HTMLElement>(`th[data-col="${CSS.escape(id)}"]`);
        const text = th?.textContent?.trim();
        return text !== undefined && text.length > 0 ? text : id;
    }, []);

    const commit = useCallback(
        (id: string, to: number, before: Map<string, number>, focus: boolean) => {
            const { order: current, movable: ids, onOrderChange: change } = latest.current;
            if (change === undefined) return;
            const next = reorderMovable(current, ids, id, to);
            pendingFlip.current = { before, focusId: focus ? id : null };
            change(next);
            setAnnouncement(t("moved", { column: labelOf(id), position: to + 1, count: ids.length }));
        },
        [labelOf, t],
    );

    /** Plays the FLIP and restores focus after the reordered header row has committed to the DOM. */
    useLayoutEffect(() => {
        const pending = pendingFlip.current;
        if (pending === null) return;
        pendingFlip.current = null;
        motion.flip(pending.before);
        if (pending.focusId === null) return;
        const th = wrapperRef.current?.querySelector<HTMLElement>(`th[data-col="${CSS.escape(pending.focusId)}"]`);
        if (th === null || th === undefined || th.contains(document.activeElement)) return;
        th.querySelector<HTMLElement>("[data-column-focus]")?.focus();
    });

    /** `Alt+Shift+←/→/Home/End` on a header — returns `true` when the key was a column move. */
    const onHeaderKeyDown = useCallback(
        (id: string, event: { key: string; altKey: boolean; shiftKey: boolean; preventDefault: () => void }) => {
            if (!event.altKey || !event.shiftKey) return false;
            if (!MOVE_KEYS.has(event.key)) return false;
            event.preventDefault();
            const ids = latest.current.movable;
            const rtl = wrapperRef.current !== null && getComputedStyle(wrapperRef.current).direction === "rtl";
            const target = resolveKeyboardMove(ids.indexOf(id), ids.length, event.key, rtl);
            if (target === null) return true;
            commit(id, target, motion.snapshot(), true);
            return true;
        },
        [commit, motion],
    );

    const isRtl = useCallback(() => wrapperRef.current !== null && getComputedStyle(wrapperRef.current).direction === "rtl", []);

    /** Index a header-menu move sends `id` to, or `null` when it can't go that way. */
    const targetOf = useCallback(
        (id: string, to: ColumnMoveTarget): number | null => {
            const ids = latest.current.movable;
            const key = MENU_MOVE_KEYS[to];
            return resolveKeyboardMove(ids.indexOf(id), ids.length, key, isRtl());
        },
        [isRtl],
    );

    const canMoveTo = useCallback((id: string, to: ColumnMoveTarget) => targetOf(id, to) !== null, [targetOf]);

    /** Header-menu move: same commit + FLIP + announcement as the keyboard path. */
    const moveTo = useCallback(
        (id: string, to: ColumnMoveTarget) => {
            const target = targetOf(id, to);
            if (target !== null) commit(id, target, motion.snapshot(), true);
        },
        [commit, motion, targetOf],
    );

    /**
     * Records where every column is now so the next committed layout change (a pin, an unpin)
     * glides into place instead of jumping. Call right before the state change.
     */
    const animateNextCommit = useCallback(
        (focusId: string | null) => {
            pendingFlip.current = { before: motion.snapshot(), focusId };
        },
        [motion],
    );

    const sensors = useSensors(
        useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
        useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    );

    const onDragStart = useCallback(
        ({ active }: DragStartEvent) => motion.start(String(active.id), latest.current.movable),
        [motion],
    );
    const onDragMove = useCallback((event: DragMoveEvent) => motion.move(event.delta.x), [motion]);
    const onDragEnd = useCallback(() => {
        lastDragEnd.current = Date.now();
        const result = motion.end();
        if (result !== null) commit(result.id, result.to, result.before, false);
    }, [commit, motion]);
    const onDragCancel = useCallback(() => motion.cancel(), [motion]);

    /** Auto-scroll near an edge moves the table under a still pointer — re-place the column. */
    useEffect(() => {
        const el = scrollRef.current;
        if (el === null) return;
        const onScroll = () => motion.rescroll();
        el.addEventListener("scroll", onScroll, { passive: true });
        return () => el.removeEventListener("scroll", onScroll);
    }, [motion, scrollRef]);

    const accessibility = useMemo<{ announcements: Announcements; screenReaderInstructions: ScreenReaderInstructions }>(
        () => ({
            announcements: {
                onDragStart: ({ active }) => t("dragStart", { column: labelOf(String(active.id)) }),
                onDragOver: () => undefined,
                onDragMove: () => undefined,
                onDragEnd: () => undefined,
                onDragCancel: ({ active }) => t("dragCancel", { column: labelOf(String(active.id)) }),
            },
            screenReaderInstructions: { draggable: t("moveHint") },
        }),
        [labelOf, t],
    );

    /** A click that lands right after a drop belongs to the drag, not to the control under it. */
    const dragJustEnded = useCallback(() => Date.now() - lastDragEnd.current < 250, []);

    return {
        grid,
        styleRef,
        wrapperRef,
        indicatorRef,
        announcement,
        onHeaderKeyDown,
        dragJustEnded,
        canMoveTo,
        moveTo,
        animateNextCommit,
        dndProps: { sensors, onDragStart, onDragMove, onDragEnd, onDragCancel, accessibility },
    };
}
