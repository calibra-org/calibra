"use client";

import { useTranslations } from "next-intl";

import { activeReportId, ANALYTICS_REPORTS } from "#/components/nav/nav-config";
import { useOverflowStrip } from "#/components/nav/overflow-fade";
import { Link, usePathname } from "#/lib/i18n/navigation";
import { cn } from "#/lib/utils";

import { useAnalyticsParams } from "../lib/use-analytics-params";

/**
 * The ten analytics reports as line tabs (spec §6.11.5), under every report's page header. The
 * sidebar has one «تحلیل و گزارش» link; this strip is how the reports are reached. They are links,
 * not a tablist (each report is its own page), with `aria-current` on the current one. The strip
 * scrolls sideways on narrow screens with an edge fade, and keeps the current report in view. The links carry the report
 * window, so switching tabs keeps it.
 */
export function AnalyticsReportTabs() {
    const navT = useTranslations("Nav");
    const pathname = usePathname();
    const activeId = activeReportId(pathname);
    const { stripRef, activeRef, style } = useOverflowStrip<HTMLDivElement>(activeId);
    /** Every tab opens on the same report window (and comparison / buckets) as the current one. */
    const { query } = useAnalyticsParams();

    return (
        <nav
            aria-label={navT("reports")}
            /** Page-level navigation: its rule runs edge to edge (into `<main>`'s padding); the tab's content and its toolbar sit inside. */
            className="-mx-4 border-border border-b px-4 md:-mx-6 md:px-6"
        >
            <div
                ref={stripRef}
                style={style}
                className="-mb-px flex gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
                {ANALYTICS_REPORTS.map((report) => {
                    const active = report.id === activeId;
                    return (
                        <Link
                            key={report.id}
                            ref={active ? activeRef : undefined}
                            href={(query === "" ? report.href : `${report.href}?${query}`) as never}
                            aria-current={active ? "page" : undefined}
                            className={cn(
                                "relative inline-flex h-9 shrink-0 items-center whitespace-nowrap px-2.5 font-medium text-ui outline-none",
                                "transition-colors duration-150 hover:duration-0 motion-reduce:transition-none",
                                "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring focus-visible:-outline-offset-2",
                                "after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:rounded-full",
                                active ? "text-foreground after:bg-foreground" : "text-muted-foreground hover:text-foreground",
                            )}
                        >
                            {navT(report.labelKey)}
                        </Link>
                    );
                })}
            </div>
        </nav>
    );
}
