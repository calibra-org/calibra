"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { startTransition, useCallback, useEffect, useId, useOptimistic, useState, type ReactNode } from "react";

import { IconButton } from "#/components/ui/button";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { RefreshCw } from "#/icons";
import { formatRelativeTime } from "#/lib/format";
import { refetchFresh } from "#/lib/queries/fresh-refetch";
import { cn } from "#/lib/utils";

import { allowedIntervals, type IntervalUnit } from "../lib/report-range";
import { type CompareMode, useAnalyticsParams } from "../lib/use-analytics-params";

import { useAnalyticsShell } from "./analytics-shell";
import { isReportQuery, reportChrome } from "./report-chrome";
import { ReportRangeControl } from "./report-range-control";

interface SegmentOption<T extends string> {
    value: T;
    label: string;
    /** Why this choice does not suit the window. */
    disabledReason?: string;
}

/** A labelled segmented control: the caption names the group for sighted users and screen readers alike. */
function LabelledSegments<T extends string>({
    label,
    value,
    options,
    onChange,
}: {
    label: string;
    value: T;
    options: SegmentOption<T>[];
    onChange: (next: T) => void;
}) {
    const labelId = useId();
    return (
        <div className="flex items-center gap-2">
            <span id={labelId} className="text-muted-foreground text-meta">
                {label}
            </span>
            <SegmentedControl aria-labelledby={labelId} value={value} onValueChange={onChange}>
                {options.map((opt) => (
                    <SegmentedControlItem key={opt.value} value={opt.value} disabledReason={opt.disabledReason}>
                        {opt.label}
                    </SegmentedControlItem>
                ))}
            </SegmentedControl>
        </div>
    );
}

/**
 * What a report's time controls offer. Every windowed report takes the window; `compare` adds the
 * comparison with the previous period / year (reports whose numbers have one); `granularity` adds
 * daily / weekly / monthly buckets (reports that draw a series over time). The map has neither.
 */
export interface AnalyticsToolbarProps {
    compare?: boolean;
    granularity?: boolean;
    /** A report's own control, placed right after the window (the map's metric toggle). */
    extra?: ReactNode;
}

/**
 * Shared analytics toolbar: the report window on the start edge, then the comparison and the
 * bucket unit, and an icon-only refresh on the end edge. Wraps cleanly on narrower viewports
 * because the trailing group is one flex child. The bucket unit shows the unit the charts actually
 * use and offers only the units that read sensibly for the window (none for a single day).
 */
export function AnalyticsToolbar({ compare: showCompare = true, granularity = true, extra }: AnalyticsToolbarProps) {
    const t = useTranslations("Analytics");
    const { compare, interval, days, setCompare, setInterval } = useAnalyticsParams();
    /**
     * The URL-state setters run in a transition so the report re-renders interruptibly; the
     * optimistic copies keep the segmented controls' own selection instant meanwhile.
     */
    const [shownCompare, setShownCompare] = useOptimistic(compare);
    const [shownInterval, setShownInterval] = useOptimistic<IntervalUnit>(interval);
    const onCompareChange = useCallback(
        (mode: CompareMode) =>
            startTransition(() => {
                setShownCompare(mode);
                setCompare(mode);
            }),
        [setShownCompare, setCompare],
    );
    const onIntervalChange = useCallback(
        (unit: IntervalUnit) =>
            startTransition(() => {
                setShownInterval(unit);
                setInterval(unit);
            }),
        [setShownInterval, setInterval],
    );

    const compareOptions: SegmentOption<CompareMode>[] = [
        { value: "none", label: t("compare.none") },
        { value: "previous_period", label: t("compare.previousPeriod") },
        { value: "previous_year", label: t("compare.previousYear") },
    ];
    const allowed = allowedIntervals(days);
    const intervalOptions: SegmentOption<IntervalUnit>[] = (["day", "week", "month"] as const).map((value) => ({
        value,
        label: t(`interval.${value}`),
        disabledReason: allowed.includes(value) ? undefined : t(`interval.unavailable.${value}`),
    }));

    return (
        <div className="flex w-full flex-wrap items-center gap-x-4 gap-y-2">
            <ReportRangeControl />
            {extra}
            <div className="ms-auto flex flex-wrap items-center gap-x-4 gap-y-2">
                {showCompare ? (
                    <LabelledSegments
                        label={t("compare.label")}
                        value={shownCompare}
                        options={compareOptions}
                        onChange={onCompareChange}
                    />
                ) : null}
                {granularity && allowed.length > 0 ? (
                    <LabelledSegments
                        label={t("interval.label")}
                        value={shownInterval}
                        options={intervalOptions}
                        onChange={onIntervalChange}
                    />
                ) : null}
                <span className="flex items-center gap-1">
                    <Freshness />
                    <RefreshButton />
                </span>
            </div>
        </div>
    );
}

/**
 * Renews the report on screen: refetches only the active report queries (the shown report's; other
 * reports and windows stay cached) with `fresh=1`, so the API recomputes instead of answering from
 * its report cache. Spins and is disabled while busy, and says «به‌روزرسانی شد» politely when done.
 * The toolbar's window, comparison and interval are URL state, so nothing else resets.
 */
function RefreshButton() {
    const t = useTranslations("Analytics");
    const queryClient = useQueryClient();
    const [busy, setBusy] = useState(false);
    const [announcement, setAnnouncement] = useState("");
    const onRefresh = async () => {
        setBusy(true);
        setAnnouncement("");
        try {
            const { failed } = await refetchFresh(queryClient, isReportQuery);
            if (!failed) setAnnouncement(t("refreshed"));
        } finally {
            setBusy(false);
        }
    };
    return (
        <>
            <IconButton
                variant="ghost"
                size="sm"
                onClick={() => void onRefresh()}
                disabled={busy}
                aria-busy={busy}
                aria-label={t("refresh")}
                data-analytics-refresh=""
            >
                <RefreshCw aria-hidden="true" className={cn(busy && "motion-safe:animate-spin")} />
            </IconButton>
            <output aria-live="polite" className="sr-only">
                {announcement}
            </output>
        </>
    );
}

/** How often the relative time re-reads the clock: every 10 s in its first minute (seconds show), then every 30 s. */
function tickDelay(ageMs: number): number {
    return ageMs < 60_000 ? 10_000 : 30_000;
}

/** The clock the freshness label reads, re-read on a timer so «… پیش» never goes stale on screen. */
function useTickingNow(at: string | null): number {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (at === null) return;
        let timer: ReturnType<typeof setTimeout>;
        const tick = (delay: number) => {
            timer = setTimeout(() => {
                const next = Date.now();
                setNow(next);
                tick(tickDelay(next - Date.parse(at)));
            }, delay);
        };
        tick(0);
        return () => clearTimeout(timer);
    }, [at]);
    return now;
}

/** The freshness slot: a fixed width that fits the longest label in both locales, on one truncated line. */
export const FRESHNESS_SLOT_CLASS =
    "inline-block w-38 shrink-0 truncate text-end text-faint text-meta tabular-nums max-sm:hidden";

/**
 * «به‌روزرسانی ۲ دقیقه پیش» beside the refresh button: how old the shown report's numbers are, next
 * to the control that renews them. The slot has a fixed width from the first paint (sized to the
 * longest label, «به‌روزرسانی ۵۹ دقیقه پیش» / "Updated 59 minutes ago"), stays blank until the report
 * hands its `generated_at` up, and uses tabular digits and truncation, so neither the text landing
 * nor its length changing («۹ ثانیه» → «۲۴ ثانیه») moves the toolbar. On phones it hides rather than
 * wrapping the controls. Only reports with a cache window show it.
 */
function Freshness() {
    const locale = useLocale() as Locale;
    const t = useTranslations("Analytics");
    const { shownId, freshness } = useAnalyticsShell();
    const at = freshness !== null && freshness.reportId === shownId ? freshness.at : null;
    const now = useTickingNow(at);
    if (!reportChrome(shownId).freshness) return null;
    /** A server clock slightly ahead of this one reads as "now", never "in 3 seconds". */
    const label =
        at === null ? null : t("updated", { when: formatRelativeTime(at, locale, new Date(Math.max(now, Date.parse(at)))) });
    return (
        <span data-analytics-freshness="" title={label ?? undefined} className={FRESHNESS_SLOT_CLASS}>
            {label ?? " "}
        </span>
    );
}
