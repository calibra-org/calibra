"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { startTransition, useCallback, useId, useOptimistic, type ReactNode } from "react";

import { IconButton } from "#/components/ui/button";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { RefreshCw } from "#/icons";
import { formatRelativeTime } from "#/lib/format";

import { allowedIntervals, type IntervalUnit } from "../lib/report-range";
import { type CompareMode, useAnalyticsParams } from "../lib/use-analytics-params";

import { useAnalyticsShell } from "./analytics-shell";
import { reportChrome } from "./report-chrome";
import { ReportRangeControl } from "./report-range-control";

interface SegmentOption<T extends string> {
    value: T;
    label: string;
    disabled?: boolean;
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
                    <SegmentedControlItem key={opt.value} value={opt.value} disabled={opt.disabled}>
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
    const queryClient = useQueryClient();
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
        disabled: !allowed.includes(value),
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
                    <IconButton
                        variant="ghost"
                        size="sm"
                        onClick={() => queryClient.invalidateQueries({ queryKey: ["analytics"] })}
                        aria-label={t("refresh")}
                    >
                        <RefreshCw aria-hidden="true" />
                    </IconButton>
                </span>
            </div>
        </div>
    );
}

/**
 * «به‌روزرسانی ۲ دقیقه پیش» beside the refresh button: how old the shown report's cached numbers
 * are, next to the control that renews them. Only reports with a cache window have it; the slot
 * keeps its place (blank) until the report hands its `generated_at` up, so nothing shifts.
 */
function Freshness() {
    const locale = useLocale() as Locale;
    const t = useTranslations("Analytics");
    const { shownId, freshness } = useAnalyticsShell();
    if (!reportChrome(shownId).freshness) return null;
    const label =
        freshness !== null && freshness.reportId === shownId
            ? t("updated", { when: formatRelativeTime(freshness.at, locale) })
            : null;
    return <span className="min-w-24 text-end text-faint text-meta tabular-nums">{label ?? "\u00A0"}</span>;
}
