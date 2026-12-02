"use client";

import type { Locale } from "@raayti/shared/i18n";
import type { ReactNode } from "react";
import {
    CartesianGrid,
    Line,
    LineChart,
    ReferenceLine,
    ResponsiveContainer,
    Tooltip,
    type TooltipContentProps,
    type TooltipValueType,
    XAxis,
    YAxis,
} from "recharts";

import { useMountOnlyAnimation } from "#/components/charts/use-mount-only-animation";
import { formatDate } from "#/lib/format";
import type { VitalThreshold } from "#/lib/queries/audience";

import { RATING_COLOR, type VitalMetric } from "./vitals-lib";

export interface VitalTrendPlotProps {
    data: Array<{ date: string; value: number | null; samples: number }>;
    metric: VitalMetric;
    threshold: VitalThreshold | undefined;
    ceiling: number;
    locale: Locale;
    format: (metric: VitalMetric, value: number | null | undefined, axisCeiling?: number) => string;
    renderTooltip: (props: TooltipContentProps<TooltipValueType, string | number>) => ReactNode;
    goodLabel: string;
    poorLabel: string;
}

/**
 * The recharts half of the speed card's trend: one metric's daily p75 with the good / poor
 * thresholds as dashed reference lines. Loaded on its own (`lazyComponent` / `useLazyModule`) so recharts stays out
 * of the audience page's first load.
 */
export function VitalTrendPlot({
    data,
    metric,
    threshold,
    ceiling,
    locale,
    format,
    renderTooltip,
    goodLabel,
    poorLabel,
}: VitalTrendPlotProps) {
    const animation = useMountOnlyAnimation();
    return (
        <ResponsiveContainer width="100%" height={220} className="[&_svg]:[direction:ltr]">
            <LineChart data={data} margin={{ top: 12, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid stroke="hsl(var(--chart-grid))" vertical={false} />
                <XAxis
                    dataKey="date"
                    tickFormatter={(value: string) => formatDate(value, locale, { month: "short", day: "numeric" })}
                    tickLine={false}
                    axisLine={false}
                    tickMargin={6}
                    minTickGap={16}
                    tick={{ fontSize: 11, fill: "hsl(var(--faint))" }}
                />
                <YAxis
                    domain={[0, ceiling]}
                    tickFormatter={(value: number) => format(metric, value, ceiling)}
                    tickLine={false}
                    axisLine={false}
                    width={64}
                    tick={{ fontSize: 11, fill: "hsl(var(--faint))" }}
                />
                {threshold ? (
                    <>
                        <ReferenceLine
                            y={threshold.good}
                            stroke={RATING_COLOR.good}
                            strokeDasharray="4 4"
                            label={{
                                value: goodLabel,
                                position: "insideTopRight",
                                fontSize: 11,
                                fill: "hsl(var(--muted-foreground))",
                            }}
                        />
                        <ReferenceLine
                            y={threshold.poor}
                            stroke={RATING_COLOR.poor}
                            strokeDasharray="4 4"
                            label={{
                                value: poorLabel,
                                position: "insideTopRight",
                                fontSize: 11,
                                fill: "hsl(var(--muted-foreground))",
                            }}
                        />
                    </>
                ) : null}
                <Tooltip cursor={{ stroke: "hsl(var(--muted-foreground))", strokeWidth: 1 }} content={renderTooltip} />
                <Line
                    type="monotone"
                    dataKey="value"
                    stroke="hsl(var(--chart-1))"
                    strokeWidth={2}
                    dot={false}
                    activeDot={{ r: 4, stroke: "hsl(var(--card))", strokeWidth: 2 }}
                    connectNulls={false}
                    {...animation}
                />
            </LineChart>
        </ResponsiveContainer>
    );
}
