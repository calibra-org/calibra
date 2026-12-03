"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useMemo } from "react";
import {
    Area,
    AreaChart,
    CartesianGrid,
    ResponsiveContainer,
    Tooltip,
    type TooltipContentProps,
    type TooltipValueType,
    XAxis,
    YAxis,
} from "recharts";

import { useMountOnlyAnimation } from "#/components/charts/use-mount-only-animation";
import { formatNumber, formatPercent } from "#/lib/format";

import { formatBucketLabel, formatBucketTick } from "../lib/report-range";
import { useAnalyticsParams } from "../lib/use-analytics-params";

import { DEVICE_COLOR, DEVICE_ORDER, type DeviceKey, deviceShareSeries } from "./audience-lib";

const CHART_MARGIN = { top: 8, right: 8, left: 0, bottom: 0 };
const AXIS_TICK = { fontSize: 11, fill: "hsl(var(--faint))" };
const Y_TICKS = [0, 0.25, 0.5, 0.75, 1];
/** The plot is drawn left-to-right in every locale (see ReportSeriesChart); only the SVG is pinned. */
const CHART_SVG_LTR = "[&_svg]:[direction:ltr]";

type SharePoint = ReturnType<typeof deviceShareSeries>[number];

/**
 * Device share over time: a 100% stacked area (mobile at the base, then desktop, then tablet — the
 * fixed entity order). Bands are separated by a 2px stroke in the card colour (the dataviz surface
 * gap) instead of a border; the crosshair snaps to a period and the tooltip lists every device's
 * share and the period's visits. The card's legend carries the latest shares as direct labels, and
 * the card's table view lists every value.
 */
export function DeviceTrendChart({
    points,
    height = 260,
}: {
    points: Array<{ date: string; date_end?: string; mobile: number; desktop: number; tablet: number; sessions: number }>;
    height?: number;
}) {
    const locale = useLocale() as Locale;
    const t = useTranslations("Analytics.audience");
    const animation = useMountOnlyAnimation();
    const data = useMemo(() => deviceShareSeries(points), [points]);
    const { interval } = useAnalyticsParams();
    const formatXTick = useCallback((value: string) => formatBucketTick(value, interval, locale), [interval, locale]);
    const formatYTick = useCallback((value: number) => formatPercent(value * 100, locale, 0), [locale]);

    const renderTooltip = useCallback(
        ({ active, payload, label }: TooltipContentProps<TooltipValueType, string | number>) => {
            if (!active || !payload || payload.length === 0) return null;
            const point = payload[0]?.payload as SharePoint | undefined;
            if (!point) return null;
            return (
                <div className="min-w-44 rounded-lg border border-border bg-popover px-3 py-2 text-popover-foreground text-meta shadow-popover">
                    <div className="mb-1.5 text-muted-foreground">
                        {formatBucketLabel(String(label), point.date_end, interval, locale)}
                    </div>
                    <ul className="flex flex-col gap-1">
                        {DEVICE_ORDER.map((device) => (
                            <li key={device} className="flex items-center justify-between gap-4">
                                <span className="flex items-center gap-2">
                                    <span
                                        aria-hidden="true"
                                        className="h-0.5 w-3 rounded-full"
                                        style={{ background: DEVICE_COLOR[device] }}
                                    />
                                    {t(`devices.${device}`)}
                                </span>
                                <span className="font-semibold tabular-nums">
                                    {formatPercent(point[device] * 100, locale, 1)}
                                </span>
                            </li>
                        ))}
                    </ul>
                    <div className="mt-1.5 border-border border-t pt-1.5 text-muted-foreground">
                        {t("deviceSplit.visits", { count: formatNumber(point.sessions, locale) })}
                    </div>
                </div>
            );
        },
        [interval, locale, t],
    );

    return (
        <ResponsiveContainer width="100%" height={height} className={CHART_SVG_LTR}>
            <AreaChart data={data} margin={CHART_MARGIN} stackOffset="expand">
                <CartesianGrid stroke="hsl(var(--chart-grid))" vertical={false} />
                <XAxis
                    dataKey="date"
                    tickFormatter={formatXTick}
                    tickLine={false}
                    axisLine={false}
                    tickMargin={6}
                    minTickGap={16}
                    tick={AXIS_TICK}
                />
                <YAxis
                    tickFormatter={formatYTick}
                    ticks={Y_TICKS}
                    domain={[0, 1]}
                    tickLine={false}
                    axisLine={false}
                    width={44}
                    tick={AXIS_TICK}
                />
                <Tooltip cursor={{ stroke: "hsl(var(--muted-foreground))", strokeWidth: 1 }} content={renderTooltip} />
                {DEVICE_ORDER.map((device: DeviceKey) => (
                    <Area
                        key={device}
                        type="monotone"
                        dataKey={device}
                        stackId="devices"
                        stroke={DEVICE_COLOR[device]}
                        strokeWidth={1.5}
                        fill={DEVICE_COLOR[device]}
                        fillOpacity={0.16}
                        activeDot={false}
                        {...animation}
                    />
                ))}
            </AreaChart>
        </ResponsiveContainer>
    );
}
