"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale } from "next-intl";
import { useCallback, useId, useMemo } from "react";
import { Area, AreaChart, CartesianGrid, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { useMountOnlyAnimation } from "#/components/charts/use-mount-only-animation";
import { formatAxisTick, formatMoney, formatNumber } from "#/lib/format";

import { formatBucketLabel, formatBucketTick, type IntervalUnit } from "../lib/report-range";

import type { SeriesPoint } from "./report-series-chart";

/** Axis tick props, the plot margin, and the tooltip box are static — hoisted so recharts sees stable identities across renders. */
const CHART_MARGIN = { top: 10, right: 6, left: 0, bottom: 0 };
const AXIS_TICK = { fontSize: 11, fill: "hsl(var(--faint))" };
const TOOLTIP_CONTENT_STYLE = {
    background: "hsl(var(--popover))",
    border: "1px solid hsl(var(--border))",
    borderRadius: 8,
    color: "hsl(var(--popover-foreground))",
    fontSize: 12,
};
const LEGEND_WRAPPER_STYLE = { fontSize: 12, color: "hsl(var(--muted-foreground))", paddingTop: 6 };
const AREA_ACTIVE_DOT = { r: 4, strokeWidth: 0 };
const LINE_ACTIVE_DOT = { r: 3, strokeWidth: 0 };

const SERIES_STROKE = "hsl(var(--chart-1))";
const COMPARE_STROKE = "hsl(var(--chart-comparison))";
const GRID_STROKE = "hsl(var(--chart-grid))";

export interface ReportSeriesPlotProps {
    data: SeriesPoint[];
    /** The bucket unit: ticks read days for daily / weekly buckets and month names for monthly ones. */
    interval: IntervalUnit;
    kind: "money" | "number";
    currentLabel: string;
    compareLabel?: string;
    showCompare: boolean;
    height: number;
}

/**
 * The plot is drawn left-to-right in every locale: under an inherited `direction: rtl` the SVG
 * `<text>` flips recharts' `text-anchor="end"` to start, pushing the Y-axis ticks into the plot.
 * Only the SVG is pinned, so the HTML tooltip and legend keep the page direction.
 */
const CHART_SVG_LTR = "[&_svg]:[direction:ltr]";

/**
 * The recharts half of {@link ReportSeriesChart}: the area + comparison line, axes, tooltip and
 * legend. Loaded on its own (`lazyComponent` / `useLazyModule`) so recharts and its d3 scales stay out of every
 * analytics page's first load.
 */
export function ReportSeriesPlot({
    data,
    interval,
    kind,
    currentLabel,
    compareLabel,
    showCompare,
    height,
}: ReportSeriesPlotProps) {
    const locale = useLocale() as Locale;
    const gradientId = useId();
    const stroke = SERIES_STROKE;
    const animation = useMountOnlyAnimation();
    const fmt = useCallback(
        (value: number) => (kind === "money" ? formatMoney(value, locale, { withSymbol: false }) : formatNumber(value, locale)),
        [kind, locale],
    );
    const formatYTick = useCallback(
        (value: number) => formatAxisTick(value, locale, { money: kind === "money" }),
        [kind, locale],
    );
    const formatXTick = useCallback((value: string) => formatBucketTick(value, interval, locale), [interval, locale]);
    /** The tooltip names the bucket's days: «۱ – ۷ آذر ۱۴۰۵» for a week, «آذر ۱۴۰۵» for a whole month. */
    const ends = useMemo(() => new Map(data.map((point) => [point.date, point.dateEnd])), [data]);
    const formatTooltipLabel = useCallback(
        (value: unknown) => formatBucketLabel(String(value), ends.get(String(value)), interval, locale),
        [ends, interval, locale],
    );
    const formatTooltipValue = useCallback(
        (value: unknown, key: unknown): [string, string] => [
            fmt(Number(value)),
            key === "value" ? currentLabel : (compareLabel ?? ""),
        ],
        [fmt, currentLabel, compareLabel],
    );
    const formatLegend = useCallback(
        (key: unknown) => (key === "value" ? currentLabel : compareLabel),
        [currentLabel, compareLabel],
    );
    const cursor = useMemo(() => ({ stroke, strokeDasharray: 3, strokeWidth: 1.5 }), [stroke]);

    return (
        <ResponsiveContainer width="100%" height={height} className={CHART_SVG_LTR}>
            <AreaChart data={data} margin={CHART_MARGIN}>
                <defs>
                    <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={stroke} stopOpacity={0.12} />
                        <stop offset="100%" stopColor={stroke} stopOpacity={0} />
                    </linearGradient>
                </defs>
                <CartesianGrid stroke={GRID_STROKE} vertical={false} />
                <XAxis
                    dataKey="date"
                    tickFormatter={formatXTick}
                    tickLine={false}
                    axisLine={false}
                    tickMargin={6}
                    minTickGap={12}
                    tick={AXIS_TICK}
                />
                <YAxis
                    tickFormatter={formatYTick}
                    allowDecimals={kind === "money"}
                    tickLine={false}
                    axisLine={false}
                    width={56}
                    tickMargin={4}
                    tick={AXIS_TICK}
                />
                <Tooltip
                    cursor={cursor}
                    contentStyle={TOOLTIP_CONTENT_STYLE}
                    labelFormatter={formatTooltipLabel}
                    formatter={formatTooltipValue}
                />
                {showCompare && compareLabel !== undefined && (
                    <Legend iconType="circle" wrapperStyle={LEGEND_WRAPPER_STYLE} formatter={formatLegend} />
                )}
                <Area
                    type="monotone"
                    dataKey="value"
                    stroke={stroke}
                    strokeWidth={1.75}
                    fill={`url(#${gradientId})`}
                    activeDot={AREA_ACTIVE_DOT}
                    {...animation}
                />
                {showCompare && (
                    <Line
                        type="monotone"
                        dataKey="compare"
                        stroke={COMPARE_STROKE}
                        strokeWidth={1.5}
                        strokeDasharray="4 4"
                        dot={false}
                        activeDot={LINE_ACTIVE_DOT}
                        {...animation}
                    />
                )}
            </AreaChart>
        </ResponsiveContainer>
    );
}
