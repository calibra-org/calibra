"use client";

import { contentWidthProps } from "@raayti/panel-kit/content-width";
import { type Query, useIsFetching } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { MetricPillToggle } from "../map/metric-pill-toggle";

import { AnalyticsHeader } from "./analytics-header";
import { AnalyticsShellProvider, useAnalyticsShell } from "./analytics-shell";
import { AnalyticsToolbar, type AnalyticsToolbarProps } from "./analytics-toolbar";
import { reportChrome } from "./report-chrome";

/**
 * A first fetch for a new report window: the query has no data of its own yet, so the widgets are
 * showing the previous window as placeholder data (or skeletons on a cold load). Background
 * refetches of a window already on screen don't count — those shouldn't dim anything.
 */
function isSwitchingWindow(query: Query): boolean {
    return query.state.data === undefined;
}

/**
 * The global window / compare / interval toolbar, sticky while the report scrolls, right under the
 * title row and the report tabs.
 *
 * It sits inside `<main>`, the scroll container, which has `px-4 py-4` (`md:px-6 md:py-5`): a
 * sticky box stops at the scroller's padding edge, so `top-0` left a gap above it that cards
 * scrolled through. The negative top offset pins it flush under the app header (mirroring the
 * negative inline margin that cancels the side padding), and the background is opaque so nothing
 * reads through it. Like the report tabs' rule, the band runs edge to edge of `<main>` (`bleed-band`
 * in the canvas colour) while the toolbar itself stays in the content column.
 */
export function AnalyticsToolbarBar(props: AnalyticsToolbarProps) {
    return (
        <div
            data-analytics-toolbar=""
            className="bleed-band sticky -top-4 z-20 flex min-h-11 items-center py-2 [--bleed-band:var(--color-background)] md:-top-5"
        >
            <AnalyticsToolbar {...props} />
        </div>
    );
}

/**
 * The toolbar the committed report asks for (`REPORT_CHROME`): windowed reports get the full bar,
 * the map the window alone plus its metric toggle, Stock (a current snapshot) none. It is the same
 * element across tabs, so its URL-state hooks and optimistic selections never remount.
 */
function ReportToolbar() {
    const { committedId, mapMetric, setMapMetric } = useAnalyticsShell();
    const { toolbar } = reportChrome(committedId);
    if (toolbar === "none") return null;
    if (toolbar === "window") {
        return (
            <AnalyticsToolbarBar
                compare={false}
                granularity={false}
                extra={<MetricPillToggle value={mapMetric} onChange={setMapMetric} />}
            />
        );
    }
    return <AnalyticsToolbarBar />;
}

/**
 * The analytics section's persistent chrome, rendered by its layout: the title row and report
 * tabs, the toolbar, then the report body — the only part the section's `loading.tsx` replaces, so
 * a tab switch skeletons the body and nothing above it.
 *
 * While a toolbar change is loading, the report keeps the previous numbers on screen (placeholder
 * data) and dims them after a short delay instead of swapping to skeletons, so nothing reflows. Only
 * the body dims; the chrome above it never does.
 *
 * On a fill page (stock's grid) the column and the body pass the height on, like `<main>` does, so
 * the grid scrolls inside its card. Report tables scroll inside their own cards too, so their
 * sticky headers never meet the sticky toolbar; the toolbar's `z-20` keeps it above them while the
 * page scrolls under it.
 *
 * The section pins the document width (`contentWidthProps("document")`): the stock report is a fill
 * page, which would otherwise widen the column to the list cap and move the title and tabs on switch.
 */
export function AnalyticsChrome({ children }: { children: ReactNode }) {
    return (
        <AnalyticsShellProvider>
            <div {...contentWidthProps("document")} className="flex flex-col gap-4 fill-host:min-h-0 fill-host:flex-1">
                <AnalyticsHeader />
                <ReportToolbar />
                <ReportBody>{children}</ReportBody>
            </div>
        </AnalyticsShellProvider>
    );
}

function ReportBody({ children }: { children: ReactNode }) {
    const switching = useIsFetching({ queryKey: ["analytics"], predicate: isSwitchingWindow }) > 0;
    return (
        <div
            data-analytics-body=""
            aria-busy={switching}
            className="fill-host:flex fill-host:min-h-0 fill-host:flex-1 fill-host:flex-col [&>*>*]:transition-opacity [&>*>*]:duration-(--duration-regular) [&>*>*]:ease-out aria-busy:[&>*>*]:opacity-60 aria-busy:[&>*>*]:delay-150 motion-reduce:[&>*>*]:transition-none"
        >
            {children}
        </div>
    );
}
