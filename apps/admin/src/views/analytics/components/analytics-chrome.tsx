"use client";

import { type Query, useIsFetching } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { usePathname } from "#/lib/i18n/navigation";

import { AnalyticsToolbar } from "./analytics-toolbar";

/**
 * A first fetch for a new report window: the query has no data of its own yet, so the widgets are
 * showing the previous window as placeholder data (or skeletons on a cold load). Background
 * refetches of a window already on screen don't count — those shouldn't dim anything.
 */
function isSwitchingWindow(query: Query): boolean {
    return query.state.data === undefined;
}

/**
 * Sticky chrome shared by every `/analytics` page: the global date / compare / interval toolbar
 * sits above the routed report. On the Stock report (a current snapshot) the windowed controls are
 * suppressed — that page renders its own status filter instead.
 *
 * While a toolbar change is loading, the report keeps the previous numbers on screen (placeholder
 * data) and dims them after a short delay instead of swapping to skeletons, so nothing reflows.
 */
export function AnalyticsChrome({ children }: { children: ReactNode }) {
    const pathname = usePathname();
    const isStock = pathname.startsWith("/analytics/stock");
    const switching = useIsFetching({ queryKey: ["analytics"], predicate: isSwitchingWindow }) > 0;

    return (
        <div className="flex flex-col gap-7">
            {!isStock && (
                <div className="sticky top-0 z-10 -mx-6 -mt-6 mb-1 border-border border-b bg-background/85 px-6 py-4 backdrop-blur">
                    <AnalyticsToolbar />
                </div>
            )}
            <div
                aria-busy={switching}
                className="transition-opacity duration-(--duration-regular) ease-out aria-busy:opacity-60 aria-busy:delay-150 motion-reduce:transition-none"
            >
                {children}
            </div>
        </div>
    );
}
