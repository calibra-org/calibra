"use client";

import { useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { startTransition, useCallback, useId, useOptimistic } from "react";

import { IconButton } from "#/components/ui/button";
import { DateFilterChip } from "#/components/ui/date-picker";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";

import { type CompareMode, type IntervalMode, useAnalyticsParams } from "../lib/use-analytics-params";

interface SegmentOption<T extends string> {
    value: T;
    label: string;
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
            <span id={labelId} className="text-muted-foreground text-xs">
                {label}
            </span>
            <SegmentedControl aria-labelledby={labelId} value={value} onValueChange={onChange}>
                {options.map((opt) => (
                    <SegmentedControlItem key={opt.value} value={opt.value}>
                        {opt.label}
                    </SegmentedControlItem>
                ))}
            </SegmentedControl>
        </div>
    );
}

/**
 * Shared analytics toolbar: the existing date-filter chip on the start edge + grouped comparison +
 * interval segmented controls + an icon-only refresh on the end edge. Wraps cleanly on narrower
 * viewports because the trailing group is one flex child (not 4 individual ones). On the Stock
 * report — a current snapshot — the windowed controls are hidden by `showWindow={false}`.
 */
export function AnalyticsToolbar({ showWindow = true }: { showWindow?: boolean }) {
    const t = useTranslations("Analytics");
    const queryClient = useQueryClient();
    const { compare, intervalMode, dateFilterValue, calendar, setDateFilter, setCompare, setInterval } = useAnalyticsParams();
    /**
     * The URL-state setters run in a transition so the report re-renders interruptibly; the
     * optimistic copies keep the segmented controls' own selection instant meanwhile.
     */
    const [shownCompare, setShownCompare] = useOptimistic(compare);
    const [shownInterval, setShownInterval] = useOptimistic(intervalMode);
    const onCompareChange = useCallback(
        (mode: CompareMode) =>
            startTransition(() => {
                setShownCompare(mode);
                setCompare(mode);
            }),
        [setShownCompare, setCompare],
    );
    const onIntervalChange = useCallback(
        (mode: IntervalMode) =>
            startTransition(() => {
                setShownInterval(mode);
                setInterval(mode);
            }),
        [setShownInterval, setInterval],
    );

    if (!showWindow) return null;

    const compareOptions: SegmentOption<CompareMode>[] = [
        { value: "none", label: t("compare.none") },
        { value: "previous_period", label: t("compare.previousPeriod") },
        { value: "previous_year", label: t("compare.previousYear") },
    ];
    const intervalOptions: SegmentOption<IntervalMode>[] = [
        { value: "auto", label: t("interval.auto") },
        { value: "day", label: t("interval.day") },
        { value: "week", label: t("interval.week") },
        { value: "month", label: t("interval.month") },
    ];

    return (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            <DateFilterChip
                fieldLabel={t("dateRange")}
                addLabel={t("dateRange")}
                value={dateFilterValue}
                onChange={setDateFilter}
                locale={calendar === "jalali" ? "fa" : "en"}
                allowedOperators={["within", "in", "before", "after"]}
                allowedGranularities={["day", "month", "quarter", "half_year", "year"]}
            />
            <div className="ms-auto flex flex-wrap items-center gap-x-4 gap-y-3">
                <LabelledSegments
                    label={t("compare.label")}
                    value={shownCompare}
                    options={compareOptions}
                    onChange={onCompareChange}
                />
                <LabelledSegments
                    label={t("interval.label")}
                    value={shownInterval}
                    options={intervalOptions}
                    onChange={onIntervalChange}
                />
                <IconButton
                    variant="ghost"
                    size="sm"
                    onClick={() => queryClient.invalidateQueries({ queryKey: ["analytics"] })}
                    aria-label={t("refresh")}
                >
                    <RefreshCw className="size-3.5" aria-hidden="true" />
                </IconButton>
            </div>
        </div>
    );
}
