"use client";

import type { Locale } from "@calibra/shared/i18n";
import { useLocale } from "next-intl";
import { useCallback } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { formatAxisTick, formatDate, formatMoney } from "#/lib/format";

import { useMountOnlyAnimation } from "./use-mount-only-animation";

/** Static chart props hoisted so recharts sees stable identities across renders. */
const CHART_MARGIN = { top: 10, right: 12, left: 0, bottom: 0 };
const AXIS_TICK = { fontSize: 11, fill: "hsl(var(--muted-foreground))" };
const TOOLTIP_CURSOR = { stroke: "hsl(var(--ring))", strokeDasharray: 3 };
const TOOLTIP_CONTENT_STYLE = {
    background: "hsl(var(--popover))",
    border: "1px solid hsl(var(--border))",
    borderRadius: 8,
    color: "hsl(var(--popover-foreground))",
    fontSize: 12,
};
const AXIS_DATE_OPTIONS: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" };

interface SalesAreaChartProps {
    data: { date: string; revenue: number }[];
    height?: number;
}

/**
 * The plot is drawn left-to-right in every locale: under an inherited `direction: rtl` the SVG
 * `<text>` flips recharts' `text-anchor="end"` to start, pushing the Y-axis ticks into the plot.
 * Only the SVG is pinned, so the HTML tooltip and legend keep the page direction.
 */
const CHART_SVG_LTR = "[&_svg]:[direction:ltr]";

export function SalesAreaChart({ data, height = 260 }: SalesAreaChartProps) {
    const locale = useLocale() as Locale;
    const animation = useMountOnlyAnimation();
    const formatXTick = useCallback((value: string) => formatDate(value, locale, AXIS_DATE_OPTIONS), [locale]);
    const formatYTick = useCallback((value: number) => formatAxisTick(value, locale, { money: true }), [locale]);
    const formatTooltipLabel = useCallback((value: unknown) => formatDate(String(value), locale), [locale]);
    const formatTooltipValue = useCallback(
        (value: unknown): [string, string] => [formatMoney(Number(value), locale), ""],
        [locale],
    );
    return (
        <ResponsiveContainer width="100%" height={height} className={CHART_SVG_LTR}>
            <AreaChart data={data} margin={CHART_MARGIN}>
                <defs>
                    <linearGradient id="salesArea" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="hsl(var(--chart-1))" stopOpacity={0.45} />
                        <stop offset="100%" stopColor="hsl(var(--chart-1))" stopOpacity={0} />
                    </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis
                    dataKey="date"
                    tickFormatter={formatXTick}
                    tickLine={false}
                    axisLine={false}
                    tick={AXIS_TICK}
                    minTickGap={12}
                />
                <YAxis tickFormatter={formatYTick} tickLine={false} axisLine={false} width={60} tick={AXIS_TICK} />
                <Tooltip
                    cursor={TOOLTIP_CURSOR}
                    contentStyle={TOOLTIP_CONTENT_STYLE}
                    labelFormatter={formatTooltipLabel}
                    formatter={formatTooltipValue}
                />
                <Area
                    type="monotone"
                    dataKey="revenue"
                    stroke="hsl(var(--chart-1))"
                    strokeWidth={2}
                    fill="url(#salesArea)"
                    {...animation}
                />
            </AreaChart>
        </ResponsiveContainer>
    );
}
