"use client";

import { useTranslations } from "next-intl";
import { useLayoutEffect, useRef, useState } from "react";

import { activeReportId, ANALYTICS_REPORTS } from "#/components/nav/nav-config";
import { useOverflowStrip } from "#/components/nav/overflow-fade";
import { PAGE_TABS_RULE } from "#/components/page-tabs";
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
            className={PAGE_TABS_RULE}
        >
            <div
                ref={stripRef}
                style={style}
                className="relative -mb-px flex gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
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
                                active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                            )}
                        >
                            {navT(report.labelKey)}
                        </Link>
                    );
                })}
                <SlidingIndicator activeId={activeId} />
            </div>
        </nav>
    );
}

/** Where the underline last sat, kept across report pages (each report remounts this strip). */
let lastIndicator: { left: number; width: number } | null = null;

/**
 * The underline under the current report, sliding from the previous report's tab like the list
 * tabs' indicator does (same `--duration-regular` ease-out geometry tween). Each report is its own
 * page, so the strip remounts on every switch: the last position is remembered at module level and
 * the new mount starts there before easing to its tab. Instant under reduced motion.
 */
function SlidingIndicator({ activeId }: { activeId: string | undefined }) {
    const [box, setBox] = useState<{ left: number; width: number; animate: boolean } | null>(null);
    const frame = useRef(0);
    /**
     * The strip is found from this element's own parent: React attaches a parent's ref only after its
     * children's layout effects run, so the strip's ref is still empty here on mount.
     */
    const self = useRef<HTMLSpanElement>(null);

    useLayoutEffect(() => {
        const strip = self.current?.parentElement;
        const tab = strip?.querySelector<HTMLElement>('[aria-current="page"]');
        if (strip === null || strip === undefined || tab === null || tab === undefined) {
            setBox(null);
            return;
        }
        const next = { left: tab.offsetLeft, width: tab.offsetWidth };
        const from = lastIndicator;
        lastIndicator = next;
        if (from === null || (from.left === next.left && from.width === next.width)) {
            setBox({ ...next, animate: false });
            return;
        }
        setBox({ ...from, animate: false });
        frame.current = window.requestAnimationFrame(() => {
            frame.current = window.requestAnimationFrame(() => setBox({ ...next, animate: true }));
        });
        return () => window.cancelAnimationFrame(frame.current);
    }, [activeId]);

    return (
        <span
            ref={self}
            aria-hidden="true"
            className={cn(
                "pointer-events-none absolute bottom-0 h-0.5 rounded-full bg-foreground",
                box === null && "invisible",
                box?.animate === true &&
                    "transition-[left,width] duration-(--duration-regular) ease-out motion-reduce:transition-none",
            )}
            style={box === null ? undefined : { left: box.left, width: box.width }}
        />
    );
}
