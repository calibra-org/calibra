"use client";

import { Suspense } from "react";

import { GLOBAL_SHEETS } from "./sheets-global";

/**
 * Mounts every global `?sheets=` host permanently inside the authenticated shell (within the
 * `NuqsAdapter`). Hosts must exist before their sheet opens so Base UI can play the enter animation; a
 * closed host renders no DOM and loads no code. Because the hosts live at the layout level, a sheet
 * survives client navigations that keep its param, comes back with Back after leaving the page,
 * restores from a reload or pasted URL, and can be stacked on top of any other sheet. Page-scoped
 * sheets are mounted by their own page.
 */
export function SheetsHost() {
    /** The hosts read `useSearchParams` (via nuqs); the boundary keeps that from opting a route out of static rendering. */
    return (
        <Suspense fallback={null}>
            {GLOBAL_SHEETS.map((sheet) => (
                <sheet.Host key={sheet.id} />
            ))}
        </Suspense>
    );
}
