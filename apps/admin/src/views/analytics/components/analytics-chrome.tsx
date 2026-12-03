"use client";

import { type Query, useIsFetching } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { AnalyticsToolbar, type AnalyticsToolbarProps } from "./analytics-toolbar";

/**
 * A first fetch for a new report window: the query has no data of its own yet, so the widgets are
 * showing the previous window as placeholder data (or skeletons on a cold load). Background
 * refetches of a window already on screen don't count — those shouldn't dim anything.
 */
function isSwitchingWindow(query: Query): boolean {
    return query.state.data === undefined;
}

/**
 * The global window / compare / interval toolbar, sticky while the report scrolls. Each windowed
 * report renders it right under its title row, so the page leads with its title like every other
 * admin page. The Stock report (a current snapshot) leaves it out; the map keeps only the window.
 *
 * It sits inside `<main>`, the scroll container, which has `px-4 py-4` (`md:px-6 md:py-5`): a
 * sticky box stops at the scroller's padding edge, so `top-0` left a gap above it that cards
 * scrolled through. The negative top offset pins it flush under the app header (mirroring the
 * negative inline margin that cancels the side padding), and the background is opaque so nothing
 * reads through it.
 */
export function AnalyticsToolbarBar(props: AnalyticsToolbarProps) {
    return (
        <div data-analytics-toolbar="" className="sticky -top-4 z-20 flex min-h-11 items-center bg-background py-2 md:-top-5">
            <AnalyticsToolbar {...props} />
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
        /**
         * On a fill page (stock's grid) this wrapper passes the height on, like `<main>` does, so the
         * grid scrolls inside its card. Report tables scroll inside their own cards too, so their
         * sticky headers never meet the sticky toolbar; the toolbar's `z-20` keeps it above them
         * while the page scrolls under it.
         */
        <div
            aria-busy={switching}
            className="fill-host:flex fill-host:min-h-0 fill-host:flex-1 fill-host:flex-col [&>*>*]:transition-opacity [&>*>*]:duration-(--duration-regular) [&>*>*]:ease-out aria-busy:[&>*>*:not([data-analytics-toolbar])]:opacity-60 aria-busy:[&>*>*]:delay-150 motion-reduce:[&>*>*]:transition-none"
        >
            {children}
        </div>
    );
}
