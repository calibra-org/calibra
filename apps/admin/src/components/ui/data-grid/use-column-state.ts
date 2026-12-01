"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { DEFAULT_STICKY_CONFIG, type StickyConfig } from "./sticky-columns";
import {
    defaultTableLayout,
    isLayoutCustom,
    layoutStorageKey,
    legacyStorageKeys,
    mergeOrder,
    migrateLegacyLayout,
    parseStoredLayout,
    serializeLayout,
    type TableLayout,
} from "./table-layout";
import type { DataTableDensity } from "./types";

/**
 * Persisted view preferences for one list page — column order, widths, visibility, pinning and
 * density — as one {@link TableLayout} under a single `localStorage` key, namespaced by the
 * caller's `id`. SSR-safe: the first render uses the defaults and the stored layout rehydrates
 * after mount. The first hydration on a browser that still has the four legacy keys folds them in
 * and deletes them.
 *
 * Companion to {@link useSelectionState} (in-memory only) and {@link useTableView} (URL state).
 */
export type { DataTableDensity };

export interface UseColumnStateOptions {
    /** Stable id used to namespace the `localStorage` key. */
    id: string;
    /** Initial visibility per column id. */
    defaultColumnVisibility?: Record<string, boolean>;
    /** Initial density. Defaults to `"cozy"` (`DEFAULT_DENSITY`). */
    defaultDensity?: DataTableDensity;
    /**
     * The page's own pinning — what `stickyColumns` used to hard-code. Applies until the operator
     * pins or unpins a column, and again after a reset.
     */
    defaultPinning?: StickyConfig;
}

function readStorage(key: string): string | null {
    try {
        return window.localStorage.getItem(key);
    } catch {
        return null;
    }
}

function writeStorage(key: string, value: string | null) {
    try {
        if (value === null) window.localStorage.removeItem(key);
        else window.localStorage.setItem(key, value);
    } catch {
        /** ignored — quota / Safari private mode. */
    }
}

export function useColumnState(options: UseColumnStateOptions) {
    const { id, defaultColumnVisibility, defaultDensity, defaultPinning } = options;
    /**
     * Callers pass inline object literals, so key the defaults by value — an identity-keyed memo
     * would re-run the hydration effect (and re-set state) on every render.
     */
    const visibleKey = JSON.stringify(defaultColumnVisibility ?? {});
    const defaults = useMemo(
        () => ({ density: defaultDensity, visible: JSON.parse(visibleKey) as Record<string, boolean> }),
        [defaultDensity, visibleKey],
    );
    const pinningKey = JSON.stringify(defaultPinning ?? null);
    const stableDefaultPinning = useMemo(() => JSON.parse(pinningKey) as StickyConfig | null, [pinningKey]);
    const [layout, setLayoutState] = useState<TableLayout>(() => defaultTableLayout(defaults));

    /** The latest committed layout, so setters compose on it without stale closures. */
    const current = useRef(layout);

    useEffect(() => {
        const key = layoutStorageKey(id);
        let restored = parseStoredLayout(readStorage(key), defaults);
        if (restored === undefined) {
            restored = migrateLegacyLayout(id, readStorage, defaults);
            if (restored !== undefined) {
                writeStorage(key, serializeLayout(restored));
                for (const legacy of Object.values(legacyStorageKeys(id))) writeStorage(legacy, null);
            }
        }
        /** No saved layout: re-apply the defaults, which a caller may derive from the viewport after mount. */
        if (restored === undefined) restored = defaultTableLayout(defaults);
        current.current = restored;
        // oxlint-disable-next-line react/set-state-in-effect -- hydrating from localStorage after mount keeps SSR and the first client render identical
        setLayoutState(restored);
    }, [id, defaults]);

    const setLayout = useCallback(
        (update: TableLayout | ((prev: TableLayout) => TableLayout)) => {
            const next = typeof update === "function" ? update(current.current) : update;
            current.current = next;
            setLayoutState(next);
            writeStorage(layoutStorageKey(id), serializeLayout(next));
        },
        [id],
    );

    const setDensity = useCallback((density: DataTableDensity) => setLayout((prev) => ({ ...prev, density })), [setLayout]);
    const setColumnVisibility = useCallback(
        (visible: Record<string, boolean>) => setLayout((prev) => ({ ...prev, visible })),
        [setLayout],
    );
    /** Accepts a full order or a subset (see {@link mergeOrder}); both land in the same stored order. */
    const setColumnOrder = useCallback(
        (order: string[]) => setLayout((prev) => ({ ...prev, order: mergeOrder(prev.order, order) })),
        [setLayout],
    );
    const setColumnSizing = useCallback(
        (widths: Record<string, number>) => setLayout((prev) => ({ ...prev, widths })),
        [setLayout],
    );
    const setColumnPinning = useCallback(
        (pins: StickyConfig) => setLayout((prev) => ({ ...prev, pinStart: pins.start ?? [], pinEnd: pins.end ?? [] })),
        [setLayout],
    );

    /** Clears every preference back to the page defaults (and the stored layout with it). */
    const reset = useCallback(() => {
        const next = defaultTableLayout(defaults);
        current.current = next;
        setLayoutState(next);
        writeStorage(layoutStorageKey(id), null);
    }, [defaults, id]);

    /** Saved pins, else the page's default, else the grid-wide default — always resolved. */
    const columnPinning = useMemo<Required<StickyConfig>>(() => {
        const fallback = stableDefaultPinning ?? DEFAULT_STICKY_CONFIG;
        return {
            start: layout.pinStart ?? fallback.start ?? [],
            end: layout.pinEnd ?? fallback.end ?? [],
        };
    }, [layout.pinStart, layout.pinEnd, stableDefaultPinning]);
    const pinnedIds = useMemo(() => [...columnPinning.start, ...columnPinning.end], [columnPinning]);

    return {
        layout,
        setLayout,
        isCustom: isLayoutCustom(layout, defaults),
        density: layout.density,
        setDensity,
        columnVisibility: layout.visible,
        setColumnVisibility,
        columnOrder: layout.order,
        setColumnOrder,
        columnSizing: layout.widths,
        setColumnSizing,
        columnPinning,
        setColumnPinning,
        pinnedIds,
        reset,
    };
}
