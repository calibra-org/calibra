"use client";

import { useTranslations } from "next-intl";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { IntentLink } from "#/components/nav/intent-link";
import { ANALYTICS_REPORTS } from "#/components/nav/nav-config";
import { useOverflowStrip } from "#/components/nav/overflow-fade";
import { PAGE_TABS_RULE } from "#/components/page-tabs";
import { useLinkStatus } from "#/lib/i18n/navigation";
import { cn } from "#/lib/utils";

import { useAnalyticsParams } from "../lib/use-analytics-params";

import { useAnalyticsShell } from "./analytics-shell";

/**
 * Reports a tab's navigation as pending to the analytics chrome while its route is on its way, so
 * the tab, its underline and the title switch on the click instead of when the route commits.
 * `useLinkStatus` drops back to `false` once history updates (or when another link takes over),
 * so the optimistic tab never outlives its navigation.
 */
function PendingSignal({ id }: { id: string }) {
    const { pending } = useLinkStatus();
    const { setPendingReport } = useAnalyticsShell();
    useEffect(() => {
        setPendingReport(id, pending);
    }, [id, pending, setPendingReport]);
    return null;
}

/**
 * The ten analytics reports as line tabs (spec §6.11.5), in the analytics layout's persistent
 * chrome: the strip mounts once for the section, so a switch only moves the underline. The sidebar
 * has one «تحلیل و گزارش» link; this strip is how the reports are reached. They are links, not a
 * tablist (each report is its own route), with `aria-current` on the current one. The strip
 * scrolls sideways on narrow screens with an edge fade, and keeps the current report in view. The
 * links carry the report window, so switching tabs keeps it, and prefetch on intent like every
 * other chrome link.
 */
export function AnalyticsReportTabs() {
    const navT = useTranslations("Nav");
    const { shownId: activeId } = useAnalyticsShell();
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
                        <IntentLink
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
                            <PendingSignal id={report.id} />
                        </IntentLink>
                    );
                })}
                <SlidingIndicator activeId={activeId} />
            </div>
        </nav>
    );
}

/**
 * The underline under the current report, sliding from the previous report's tab like the list
 * tabs' indicator does (same `--duration-regular` ease-out geometry tween). The strip lives in the
 * section layout and never remounts on a switch, so the underline tweens from where it sat. The
 * first placement and a re-measure after a resize (web fonts, a narrower window) are instant, as
 * is everything under reduced motion.
 */
function SlidingIndicator({ activeId }: { activeId: string }) {
    const [box, setBox] = useState<{ left: number; width: number; animate: boolean } | null>(null);
    /**
     * The strip is found from this element's own parent: React attaches a parent's ref only after its
     * children's layout effects run, so the strip's ref is still empty here on mount.
     */
    const self = useRef<HTMLSpanElement>(null);
    const placed = useRef(false);

    useLayoutEffect(() => {
        const strip = self.current?.parentElement;
        const measure = (animate: boolean) => {
            const tab = strip?.querySelector<HTMLElement>('[aria-current="page"]');
            if (tab === null || tab === undefined) {
                setBox(null);
                return;
            }
            const next = { left: tab.offsetLeft, width: tab.offsetWidth };
            setBox((prev) =>
                prev !== null && prev.left === next.left && prev.width === next.width ? prev : { ...next, animate },
            );
        };
        measure(placed.current);
        placed.current = true;
        if (strip === null || strip === undefined || typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(() => measure(false));
        observer.observe(strip);
        return () => observer.disconnect();
    }, [activeId]);

    return (
        <span
            ref={self}
            aria-hidden="true"
            data-report-indicator=""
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
