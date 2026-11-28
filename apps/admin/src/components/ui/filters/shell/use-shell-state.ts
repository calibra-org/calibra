"use client";

/**
 * Owns the shell's view state: which facet is active, and the focus handoffs between the rail and
 * the detail pane. Kept out of the filter store on purpose — switching category is a view change
 * and must never touch the draft.
 */
import { useCallback, useMemo, useRef, useState } from "react";

import type { ShellValue } from "./shell-context";

/** The `data-slot` the rail stamps on its options, so focus handoffs can find them in the DOM. */
export const RAIL_ITEM_SLOT = "filters-rail-item";

/** Everything focusable inside the detail pane, in document order. */
const FOCUSABLE =
    'input:not([disabled]), button:not([disabled]), [role="option"], [role="checkbox"], [role="radio"], [tabindex]:not([tabindex="-1"])';

/** Build the shell value for a `Filters.Menu`. */
export function useShellState(defaultFacet?: string): ShellValue {
    const [activeFacet, setActiveFacetState] = useState<string | null>(defaultFacet ?? null);
    const railEl = useRef<HTMLElement | null>(null);
    const detailEl = useRef<HTMLElement | null>(null);

    const registerRail = useCallback((element: HTMLElement | null) => {
        railEl.current = element;
    }, []);
    const registerDetail = useCallback((element: HTMLElement | null) => {
        detailEl.current = element;
    }, []);

    const setActiveFacet = useCallback((facet: string) => setActiveFacetState(facet), []);

    const focusDetail = useCallback(() => {
        const pane = detailEl.current;
        if (pane === null) return;
        /**
         * Search first when a facet has one — it is the fastest way into a long option list, and it
         * is what a sighted pointer user reaches for too. Otherwise take the first focusable.
         */
        const search = pane.querySelector<HTMLElement>('input[type="search"], input[type="text"]');
        (search ?? pane.querySelector<HTMLElement>(FOCUSABLE))?.focus();
    }, []);

    const focusRail = useCallback(() => {
        railEl.current?.querySelector<HTMLElement>(`[data-slot="${RAIL_ITEM_SLOT}"][data-selected]`)?.focus();
    }, []);

    /** The pointer path. Separate from `setActiveFacet` so a drill-down frame can also navigate. */
    const activateFacet = useCallback((facet: string) => setActiveFacetState(facet), []);

    return useMemo(
        () => ({ activeFacet, setActiveFacet, activateFacet, focusDetail, focusRail, registerRail, registerDetail }),
        [activeFacet, setActiveFacet, activateFacet, focusDetail, focusRail, registerRail, registerDetail],
    );
}
