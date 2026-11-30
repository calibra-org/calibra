"use client";

import { type Query, useIsFetching } from "@tanstack/react-query";
import type { ReactNode } from "react";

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
 * The global date / compare / interval toolbar, sticky while the report scrolls. Each windowed
 * report renders it right under its title row, so the page leads with its title like every other
 * admin page. The Stock report (a current snapshot) leaves it out and renders its own status filter.
 *
 * It sits inside `<main>`, the scroll container, which has `p-6`: a sticky box stops at the
 * scroller's padding edge, so `top-0` left a 24px gap above it that cards scrolled through. `-top-6`
 * pins it flush under the app header (mirroring the `-mx-6` that cancels the side padding), and the
 * background is opaque so nothing reads through it.
 */
export function AnalyticsToolbarBar() {
    return (
        <div data-analytics-toolbar="" className="sticky -top-6 z-10 -mx-6 border-border border-y bg-background px-6 py-3">
            <AnalyticsToolbar />
        </div>
    );
}

/**
 * Wrapper shared by every `/analytics` page. While a toolbar change is loading, the report keeps
 * the previous numbers on screen (placeholder data) and dims them after a short delay instead of
 * swapping to skeletons, so nothing reflows. The toolbar itself is excluded from the dimming.
 */
export function AnalyticsChrome({ children }: { children: ReactNode }) {
    const switching = useIsFetching({ queryKey: ["analytics"], predicate: isSwitchingWindow }) > 0;

    return (
        <div
            aria-busy={switching}
            className="[&>*>*]:transition-opacity [&>*>*]:duration-(--duration-regular) [&>*>*]:ease-out aria-busy:[&>*>*:not([data-analytics-toolbar])]:opacity-60 aria-busy:[&>*>*]:delay-150 motion-reduce:[&>*>*]:transition-none"
        >
            {children}
        </div>
    );
}
