"use client";

import type { Locale } from "@calibra/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useId, useMemo } from "react";
import { Area, AreaChart, CartesianGrid, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { useMountOnlyAnimation } from "#/components/charts/use-mount-only-animation";
import { CardContent, CardHeader, CardRoot, CardTitle } from "#/components/ui/card";
import { Skeleton } from "#/components/ui/skeleton";
import { formatAxisTick, formatDate, formatMoney, formatNumber } from "#/lib/format";

import type { ReportErrorProps } from "../lib/report-query-error";

import { ReportErrorState } from "./report-error";

export interface SeriesPoint {
    date: string;
    value: number;
    compare?: number;
}

/** Visual category for the chart — drives the line + gradient colour. Matches StatCard tones. */
export type SeriesChartTone = "default" | "success" | "info" | "warning" | "danger";

/** Axis tick props, the plot margin, and the tooltip box are static — hoisted so recharts sees stable identities across renders. */
const CHART_MARGIN = { top: 10, right: 6, left: 0, bottom: 0 };
const AXIS_TICK = { fontSize: 11, fill: "hsl(var(--muted-foreground))" };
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
const AXIS_DATE_OPTIONS: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" };

const TONE_STROKE: Record<SeriesChartTone, string> = {
    default: "hsl(var(--chart-1))",
    success: "hsl(var(--success))",
    info: "hsl(var(--info))",
    warning: "hsl(var(--warning))",
    danger: "hsl(var(--danger))",
};

interface ReportSeriesChartProps extends ReportErrorProps {
    title: string;
    data: SeriesPoint[];
    kind: "money" | "number";
    currentLabel: string;
    compareLabel?: string;
    showCompare?: boolean;
    isLoading?: boolean;
    height?: number;
    tone?: SeriesChartTone;
}

/**
 * Analytics line chart with a soft gradient fill beneath the curve. One current series plus an
 * optional dashed comparison overlay; locale-aware money / count formatting on the axis +
 * tooltip; legend appears only when comparison is on. `tone` drives the stroke + gradient colour
 * so charts on the same dashboard read as distinct categories at a glance. Empty windows show an
 * explicit message rather than a stranded axis; a failed load shows an error with Retry instead.
 */
/**
 * The plot is drawn left-to-right in every locale: under an inherited `direction: rtl` the SVG
 * `<text>` flips recharts' `text-anchor="end"` to start, pushing the Y-axis ticks into the plot.
 * Only the SVG is pinned, so the HTML tooltip and legend keep the page direction.
 */
const CHART_SVG_LTR = "[&_svg]:[direction:ltr]";

export function ReportSeriesChart({
    title,
    data,
    kind,
    currentLabel,
    compareLabel,
    showCompare = false,
    isLoading = false,
    height = 280,
    tone = "default",
    isError = false,
    onRetry,
    isRetrying,
}: ReportSeriesChartProps) {
    const locale = useLocale() as Locale;
    const t = useTranslations("Analytics");
    const gradientId = useId();
    const stroke = TONE_STROKE[tone];
    const animation = useMountOnlyAnimation();
    const fmt = useCallback(
        (value: number) => (kind === "money" ? formatMoney(value, locale, { withSymbol: false }) : formatNumber(value, locale)),
        [kind, locale],
    );
    const formatYTick = useCallback(
        (value: number) => formatAxisTick(value, locale, { money: kind === "money" }),
        [kind, locale],
    );
    const hasData = useMemo(() => data.some((d) => d.value !== 0 || (d.compare ?? 0) !== 0), [data]);
    const formatXTick = useCallback((value: string) => formatDate(value, locale, AXIS_DATE_OPTIONS), [locale]);
    const formatTooltipLabel = useCallback((value: unknown) => formatDate(String(value), locale), [locale]);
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
        <CardRoot className="gap-0 p-0">
            <CardHeader className="px-5 pt-5 pb-3">
                <CardTitle className="text-base">{title}</CardTitle>
            </CardHeader>
            <CardContent className="px-2 pb-3">
                {isLoading ? (
                    <Skeleton className="mx-3 rounded-md" style={{ height }} />
                ) : isError ? (
                    <ReportErrorState onRetry={onRetry} isRetrying={isRetrying} style={{ height }} />
                ) : hasData ? (
                    <ResponsiveContainer width="100%" height={height} className={CHART_SVG_LTR}>
                        <AreaChart data={data} margin={CHART_MARGIN}>
                            <defs>
                                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="0%" stopColor={stroke} stopOpacity={0.35} />
                                    <stop offset="100%" stopColor={stroke} stopOpacity={0} />
                                </linearGradient>
                            </defs>
                            <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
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
                                strokeWidth={2.25}
                                fill={`url(#${gradientId})`}
                                activeDot={AREA_ACTIVE_DOT}
                                {...animation}
                            />
                            {showCompare && (
                                <Line
                                    type="monotone"
                                    dataKey="compare"
                                    stroke="hsl(var(--muted-foreground))"
                                    strokeWidth={1.75}
                                    strokeDasharray="4 4"
                                    dot={false}
                                    activeDot={LINE_ACTIVE_DOT}
                                    {...animation}
                                />
                            )}
                        </AreaChart>
                    </ResponsiveContainer>
                ) : (
                    <div className="grid place-items-center text-muted-foreground text-sm" style={{ height }}>
                        {t("empty")}
                    </div>
                )}
            </CardContent>
        </CardRoot>
    );
}
