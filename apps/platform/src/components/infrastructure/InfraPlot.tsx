"use client";

import { useReducedMotion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { useId, useMemo } from "react";
import {
    Area,
    AreaChart,
    CartesianGrid,
    Line,
    LineChart,
    ReferenceArea,
    ReferenceLine,
    ResponsiveContainer,
    Tooltip,
    usePlotArea,
    useYAxisScale,
    XAxis,
    YAxis,
} from "recharts";

import { breachStarts, gradientStops, levelOf, onScale, SEVERITY_COLOR } from "#/components/charts/severity";
import { SeverityMarker } from "#/components/charts/SeverityMarker";
import { formatDateTime } from "#/lib/format";
import type { InfraRange, InfraThreshold } from "#/lib/types";
import { cn } from "#/lib/utils";

import type { ChartSeries, Row } from "./InfraChart";

/**
 * The recharts half of {@link InfraChart}: one plot (a graded area, a single area or categorical
 * lines). Loaded on its own (`lazyComponent` / `useLazyModule`) so recharts and its d3 scales stay out of the
 * infrastructure and shop pages' first load.
 */

/** Fixed categorical order (`--viz-*` tokens, validated); a series keeps its slot by its sorted label. */
const SLOTS = ["hsl(var(--viz-1))", "hsl(var(--viz-2))", "hsl(var(--viz-3))", "hsl(var(--viz-4))", "hsl(var(--viz-5))"];

function tickFormatter(range: InfraRange, locale: string) {
    const fmt = new Intl.DateTimeFormat(
        locale === "fa" ? "fa-IR" : "en-US",
        range === "7d" ? { weekday: "short", day: "numeric" } : { hour: "2-digit", minute: "2-digit", hour12: false },
    );
    return (ms: number) => fmt.format(new Date(ms));
}

/**
 * The colour stops of a graded series, laid out in the plot's pixel space (`userSpaceOnUse`), so
 * the stroke and the fill change colour exactly where the line crosses a reference line. Rendered
 * as a chart child to read the live y-scale; the gradient therefore follows resizes and domain
 * changes without any measuring of our own.
 */
function SeverityGradients({ id, band }: { id: string; band: InfraThreshold }) {
    const scale = useYAxisScale();
    const plot = usePlotArea();
    if (!scale || !plot) return null;
    const top = plot.y;
    const bottom = plot.y + plot.height;
    const stops = gradientStops(band, (v) => Number(scale(v)), top, bottom);
    return (
        <defs>
            <linearGradient id={`${id}-stroke`} gradientUnits="userSpaceOnUse" x1="0" y1={top} x2="0" y2={bottom}>
                {stops.map((s, i) => (
                    <stop key={`${s.level}-${i}`} offset={s.offset} stopColor={SEVERITY_COLOR[s.level]} />
                ))}
            </linearGradient>
            <linearGradient id={`${id}-fill`} gradientUnits="userSpaceOnUse" x1="0" y1={top} x2="0" y2={bottom}>
                {stops.map((s, i) => (
                    <stop
                        key={`${s.level}-${i}`}
                        offset={s.offset}
                        stopColor={SEVERITY_COLOR[s.level]}
                        stopOpacity={s.level === "ok" ? 0.14 : 0.22}
                    />
                ))}
            </linearGradient>
            <pattern id={`${id}-hatch`} patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(45)">
                <line x1="0" y1="0" x2="0" y2="6" stroke={SEVERITY_COLOR.critical} strokeWidth="1.5" strokeOpacity="0.28" />
            </pattern>
        </defs>
    );
}

/**
 * Evenly spaced y ticks from 0 to `top`, minus any whose label repeats the previous one (a count
 * axis topping out at 1.2 would otherwise read 0 · 0 · 1 · 1 · 1).
 */
function yTicks(top: number, count: number, format: (value: number) => string): number[] {
    const out: number[] = [];
    let last = "";
    for (let i = 0; i < count; i++) {
        const value = (top * i) / (count - 1);
        const label = format(value);
        if (label !== last) out.push(value);
        last = label;
    }
    return out;
}

export interface PlotProps {
    series: ChartSeries[];
    rows: Row[];
    range: InfraRange;
    format: (value: number) => string;
    top: number;
    band?: InfraThreshold;
    height: string;
    compact?: boolean;
}

/** One plot: a graded area (with `band`), a single area, or categorical lines. */
export function InfraPlot({ series, rows, range, format, top, band, height, compact = false }: PlotProps) {
    const locale = useLocale();
    const t = useTranslations("Monitoring");
    const reduce = useReducedMotion();
    const id = `infra-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
    const tick = tickFormatter(range, locale);
    const labelOf = new Map(series.map((s) => [s.id, s.label]));
    const multi = series.length > 1;
    const graded = band !== undefined && !multi;
    const only = series[0];
    const starts = useMemo(
        () =>
            new Set(
                graded && only
                    ? breachStarts(
                          rows.map((r) => r[only.id]),
                          band,
                      )
                    : [],
            ),
        [graded, only, rows, band],
    );

    const tooltip = (
        <Tooltip
            cursor={{ stroke: "hsl(var(--muted-foreground))", strokeDasharray: "3 3" }}
            content={({ active, payload, label }) => {
                if (!active || !payload || payload.length === 0) return null;
                return (
                    <div className="min-w-36 rounded-lg border border-border bg-popover px-3 py-2 text-popover-foreground text-xs shadow-popover">
                        <div className="mb-1 text-muted-foreground">
                            {formatDateTime(new Date(Number(label)).toISOString(), locale)}
                        </div>
                        {payload.map((item) => {
                            const value = Number(item.value);
                            const level = graded ? levelOf(value, band) : "unknown";
                            return (
                                <div key={String(item.dataKey)} className="flex flex-col gap-0.5">
                                    <div className="flex items-center justify-between gap-3">
                                        <bdi>{labelOf.get(String(item.dataKey)) ?? String(item.dataKey)}</bdi>
                                        <span className="font-medium tabular-nums" dir="ltr">
                                            {format(value)}
                                        </span>
                                    </div>
                                    {level === "warning" || level === "critical" ? (
                                        <div
                                            className={cn(
                                                "flex items-center gap-1.5 font-medium",
                                                level === "critical" ? "text-danger" : "text-warning",
                                            )}
                                        >
                                            <SeverityMarker level={level} className="size-2.5" />
                                            {t(`severity.${level}Tip`, {
                                                value: format(level === "critical" ? band!.critical : band!.warning),
                                            })}
                                        </div>
                                    ) : null}
                                </div>
                            );
                        })}
                    </div>
                );
            }}
        />
    );

    const axes = (
        <>
            <CartesianGrid stroke="hsl(var(--border-subtle))" vertical={false} />
            <XAxis
                dataKey="ts"
                type="number"
                scale="time"
                domain={["dataMin", "dataMax"]}
                tick={{ fontSize: compact ? 10 : 11 }}
                stroke="hsl(var(--muted-foreground))"
                tickLine={false}
                minTickGap={compact ? 48 : 32}
                tickFormatter={tick}
            />
            <YAxis
                tick={{ fontSize: compact ? 10 : 11 }}
                stroke="hsl(var(--muted-foreground))"
                tickLine={false}
                axisLine={false}
                width={compact ? 52 : 64}
                domain={[0, top]}
                ticks={yTicks(top, compact ? 3 : 5, format)}
                allowDataOverflow
                tickFormatter={(v: number) => format(v)}
            />
            {tooltip}
        </>
    );

    const thresholdLines = band ? (
        <>
            {band.direction === "above" && onScale(band.critical, top) ? (
                <ReferenceArea y1={band.critical} y2={top} fill={`url(#${id}-hatch)`} strokeOpacity={0} ifOverflow="hidden" />
            ) : null}
            {onScale(band.warning, top) ? (
                <ReferenceLine
                    y={band.warning}
                    stroke={SEVERITY_COLOR.warning}
                    strokeDasharray="5 4"
                    strokeWidth={1.25}
                    ifOverflow="hidden"
                />
            ) : null}
            {onScale(band.critical, top) ? (
                <ReferenceLine
                    y={band.critical}
                    stroke={SEVERITY_COLOR.critical}
                    strokeDasharray="5 4"
                    strokeWidth={1.25}
                    ifOverflow="hidden"
                />
            ) : null}
        </>
    ) : null;

    const margin = { top: 8, right: 8, bottom: 0, left: 0 };

    return (
        <div className={cn("w-full", height)} dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
                {multi ? (
                    <LineChart data={rows} margin={margin}>
                        {axes}
                        {thresholdLines}
                        {series.map((s, index) => (
                            <Line
                                key={s.id}
                                type="monotone"
                                dataKey={s.id}
                                name={s.id}
                                stroke={SLOTS[index % SLOTS.length]}
                                strokeWidth={2}
                                dot={false}
                                activeDot={{ r: 4, strokeWidth: 2, stroke: "hsl(var(--card))" }}
                                connectNulls={false}
                                isAnimationActive={!reduce}
                                animationDuration={500}
                            />
                        ))}
                    </LineChart>
                ) : (
                    <AreaChart data={rows} margin={margin}>
                        {graded ? (
                            <SeverityGradients id={id} band={band} />
                        ) : (
                            <defs>
                                <linearGradient id={`${id}-fill`} x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="0%" stopColor={SEVERITY_COLOR.ok} stopOpacity={0.3} />
                                    <stop offset="100%" stopColor={SEVERITY_COLOR.ok} stopOpacity={0} />
                                </linearGradient>
                            </defs>
                        )}
                        {axes}
                        {thresholdLines}
                        {only ? (
                            <Area
                                type="monotone"
                                dataKey={only.id}
                                name={only.id}
                                stroke={graded ? `url(#${id}-stroke)` : SEVERITY_COLOR.ok}
                                strokeWidth={2}
                                fill={`url(#${id}-fill)`}
                                dot={(props: { index?: number; cx?: number; cy?: number; value?: unknown }) => {
                                    const index = props.index ?? -1;
                                    const value = Array.isArray(props.value) ? props.value[1] : props.value;
                                    const level = levelOf(Number(value), band);
                                    if (
                                        !starts.has(index) ||
                                        (level !== "warning" && level !== "critical") ||
                                        !props.cx ||
                                        !props.cy
                                    ) {
                                        return <g key={`dot-${index}`} />;
                                    }
                                    return <SeverityMarker key={`dot-${index}`} level={level} svg x={props.cx} y={props.cy} />;
                                }}
                                activeDot={{ r: 4, strokeWidth: 2, stroke: "hsl(var(--card))" }}
                                connectNulls={false}
                                isAnimationActive={!reduce}
                                animationDuration={500}
                            />
                        ) : null}
                    </AreaChart>
                )}
            </ResponsiveContainer>
        </div>
    );
}
