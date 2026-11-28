"use client";

import { useCallback, useState } from "react";

import type { ReportWindow } from "#/lib/queries/analytics";

interface PageState {
    key: string;
    page: number;
}

/** The page a report table should request: the stored page while its reset key still matches, page 1 once it doesn't. */
export function resolvePage(state: PageState, resetKey: string): number {
    return state.key === resetKey ? state.page : 1;
}

/**
 * Serialise everything that changes a report table's result set — the date window, chart interval,
 * plus any per-report filters — into one reset key. Comparison bounds are left out on purpose: the
 * table request never sends them, so toggling the comparison must not throw the operator off their page.
 */
export function reportResetKey(
    window: Pick<ReportWindow, "from" | "to" | "interval">,
    ...filters: (string | number | undefined)[]
): string {
    return JSON.stringify([window.from, window.to, window.interval, ...filters]);
}

/**
 * Report-table page state that snaps back to page 1 whenever `resetKey` changes. The page is stored
 * together with the key it was chosen under and derived at render, so a new range never fires one
 * wasted request for the stale page (as a reset-in-effect would) and never strands the operator on
 * "page 4 of 1".
 */
export function useReportPage(resetKey: string): [page: number, setPage: (page: number) => void] {
    const [state, setState] = useState<PageState>({ key: resetKey, page: 1 });
    const setPage = useCallback((page: number) => setState({ key: resetKey, page }), [resetKey]);
    return [resolvePage(state, resetKey), setPage];
}
