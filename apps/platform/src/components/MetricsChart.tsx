"use client";

import { useReducedMotion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { useId } from "react";
import { Area, AreaChart, CartesianGrid, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { formatCalendarDate, formatChartTick, formatMoneyIn, formatNumber } from "#/lib/format";
import type { TenantMetrics } from "#/lib/types";

/**
 * Native per-tenant chart: revenue as a filled area + orders as an overlaid line, sharing the time
 * axis. Revenue rides the signature violet accent; orders use the electric-cyan data accent so the
 * two series read apart. Recharts draws the series in on mount unless reduced motion is requested.
 * Colours reference the shadcn HSL token set so the chart follows the console theme.
 *
 * Axis ticks and the tooltip are localized (Jalali dates and Persian digits under `fa`), revenue is
 * shown as exact toman from the tenant's minor units, and the gradient id is per instance so two
 * charts on one page never share or clobber each other's fill.
 */
export function MetricsChart({ metrics }: { metrics: TenantMetrics }) {
    const reduce = useReducedMotion();
    const locale = useLocale();
    const t = useTranslations("Metrics");
    const gradientId = `rev-${useId().replace(/:/g, "")}`;
    const unit = metrics.range.unit;
    const currency = metrics.currency_code;

    return (
        <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={metrics.series} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
                    <defs>
                        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity={0.35} />
                            <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity={0} />
                        </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                    <XAxis
                        dataKey="day"
                        tick={{ fontSize: 11 }}
                        stroke="hsl(var(--muted-foreground))"
                        minTickGap={24}
                        tickFormatter={(day: string) => formatChartTick(day, locale, unit)}
                    />
                    <YAxis yAxisId="rev" hide />
                    <YAxis yAxisId="ord" orientation="right" hide />
                    <Tooltip
                        contentStyle={{
                            background: "hsl(var(--popover))",
                            border: "1px solid hsl(var(--border))",
                            borderRadius: 8,
                            fontSize: 12,
                        }}
                        labelStyle={{ color: "hsl(var(--muted-foreground))" }}
                        labelFormatter={(day) =>
                            unit === "month"
                                ? formatChartTick(String(day), locale, unit)
                                : formatCalendarDate(String(day), locale)
                        }
                        formatter={(value, name) =>
                            name === "revenue"
                                ? [formatMoneyIn(Number(value), locale, currency), t("revenue")]
                                : [formatNumber(Number(value), locale), t("orders")]
                        }
                    />
                    <Area
                        yAxisId="rev"
                        type="monotone"
                        dataKey="revenue"
                        stroke="hsl(var(--primary))"
                        strokeWidth={2}
                        fill={`url(#${gradientId})`}
                        isAnimationActive={!reduce}
                        animationDuration={700}
                        animationEasing="ease-out"
                    />
                    <Line
                        yAxisId="ord"
                        type="monotone"
                        dataKey="orders"
                        stroke="hsl(var(--chart-2))"
                        strokeWidth={1.5}
                        dot={false}
                        isAnimationActive={!reduce}
                        animationDuration={700}
                        animationEasing="ease-out"
                    />
                </AreaChart>
            </ResponsiveContainer>
        </div>
    );
}
