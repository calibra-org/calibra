"use client";

import { useReducedMotion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { useId, useMemo } from "react";
import { Area, AreaChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { Panel } from "#/components/Panel";
import { Skeleton } from "#/components/ui/skeleton";
import { formatDateTime } from "#/lib/format";
import type { InfraRange, InfraSeries } from "#/lib/types";
import { cn } from "#/lib/utils";

/** Fixed categorical order (`--viz-*` tokens, validated); a series keeps its slot by its sorted label. */
const SLOTS = ["hsl(var(--viz-1))", "hsl(var(--viz-2))", "hsl(var(--viz-3))", "hsl(var(--viz-4))", "hsl(var(--viz-5))"];
const SWATCH = ["bg-viz-1", "bg-viz-2", "bg-viz-3", "bg-viz-4", "bg-viz-5"];

/** Server bucket width per range (`RANGES` in the api's samples service). */
const STEP_MS: Record<InfraRange, number> = { "1h": 60_000, "24h": 900_000, "7d": 7_200_000 };

export interface ChartSeries {
    id: string;
    label: string;
    points: InfraSeries["points"];
}

function tickFormatter(range: InfraRange, locale: string) {
    const fmt = new Intl.DateTimeFormat(
        locale === "fa" ? "fa-IR" : "en-US",
        range === "7d" ? { weekday: "short", day: "numeric" } : { hour: "2-digit", minute: "2-digit", hour12: false },
    );
    return (ms: number) => fmt.format(new Date(ms));
}

/**
 * One measure over time, on ONE y-axis (never dual-axis: a second measure gets its own chart).
 * A single series is a filled area in the console's chart accent; several series (queues,
 * containers, disks) are 2px lines in the fixed `--viz-*` order with a legend above the plot, so
 * identity never rests on colour alone. Hovering shows a crosshair tooltip with every series'
 * value at that bucket. Ticks and tooltip are localized (Persian digits + Jalali dates under `fa`).
 * With no samples yet the plot area says so instead of drawing an empty frame.
 */
export function InfraChart({
    title,
    description,
    series,
    range,
    format,
    loading = false,
    className,
    yMax,
    yFloor,
}: {
    title: string;
    description?: string;
    series: ChartSeries[];
    range: InfraRange;
    format: (value: number) => string;
    loading?: boolean;
    className?: string;
    /** Fixed upper bound (e.g. 1 for ratios) so a quiet hour doesn't look like a spike. */
    yMax?: number;
    /** Minimum top of the y-scale (e.g. 5% for error rates) so an all-zero series sits on the floor. */
    yFloor?: number;
}) {
    const locale = useLocale();
    const t = useTranslations("Infra");
    const reduce = useReducedMotion();
    const gradientId = `infra-${useId().replace(/:/g, "")}`;
    const ordered = useMemo(() => [...series].sort((a, b) => a.id.localeCompare(b.id)), [series]);
    /**
     * Rows on the full bucket grid between the first and last sample: a bucket with no sample (no
     * traffic for p95, sampler down) stays a visible gap instead of a line interpolated across it.
     */
    const rows = useMemo(() => {
        const byTs = new Map<number, Record<string, number | null>>();
        for (const s of ordered) {
            for (const p of s.points) {
                const ts = Date.parse(p.t);
                const row = byTs.get(ts) ?? { ts };
                row[s.id] = p.v;
                byTs.set(ts, row);
            }
        }
        if (byTs.size === 0) return [];
        const step = STEP_MS[range];
        const stamps = [...byTs.keys()];
        const first = Math.min(...stamps);
        const last = Math.max(...stamps);
        const out: Array<Record<string, number | null>> = [];
        for (let ts = first; ts <= last; ts += step) out.push(byTs.get(ts) ?? { ts });
        return out;
    }, [ordered, range]);
    const sampled = rows.filter((row) => Object.keys(row).length > 1).length;
    const multi = ordered.length > 1;
    const tick = tickFormatter(range, locale);
    const labelOf = new Map(ordered.map((s) => [s.id, s.label]));

    const axes = (
        <>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
            <XAxis
                dataKey="ts"
                type="number"
                scale="time"
                domain={["dataMin", "dataMax"]}
                tick={{ fontSize: 11 }}
                stroke="hsl(var(--muted-foreground))"
                tickLine={false}
                minTickGap={32}
                tickFormatter={tick}
            />
            <YAxis
                tick={{ fontSize: 11 }}
                stroke="hsl(var(--muted-foreground))"
                tickLine={false}
                axisLine={false}
                width={64}
                domain={[0, yMax ?? ((dataMax: number) => Math.max(dataMax, yFloor ?? 0))]}
                tickFormatter={(v: number) => format(v)}
            />
            <Tooltip
                cursor={{ stroke: "hsl(var(--muted-foreground))", strokeDasharray: "3 3" }}
                contentStyle={{
                    background: "hsl(var(--popover))",
                    border: "1px solid hsl(var(--border))",
                    borderRadius: 8,
                    fontSize: 12,
                    color: "hsl(var(--popover-foreground))",
                }}
                labelStyle={{ color: "hsl(var(--muted-foreground))" }}
                labelFormatter={(ts) => formatDateTime(new Date(Number(ts)).toISOString(), locale)}
                formatter={(value, name) => [format(Number(value)), labelOf.get(String(name)) ?? String(name)]}
            />
        </>
    );

    return (
        <Panel title={title} description={description} className={className}>
            {multi ? (
                <ul className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground text-xs">
                    {ordered.map((s, index) => (
                        <li key={s.id} className="flex items-center gap-1.5">
                            <span aria-hidden className={cn("h-0.5 w-3 rounded-full", SWATCH[index % SWATCH.length])} />
                            <bdi className="text-foreground">{s.label}</bdi>
                        </li>
                    ))}
                </ul>
            ) : null}
            <div className="h-52 w-full" dir="ltr">
                {loading && rows.length === 0 ? (
                    <Skeleton className="h-full w-full" />
                ) : sampled < 2 ? (
                    <div className="grid h-full place-items-center rounded-md border border-border/60 border-dashed px-4 text-center text-muted-foreground text-sm">
                        {t("noSamples")}
                    </div>
                ) : (
                    <ResponsiveContainer width="100%" height="100%">
                        {multi ? (
                            <LineChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                                {axes}
                                {ordered.map((s, index) => (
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
                            <AreaChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                                <defs>
                                    <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="0%" stopColor="hsl(var(--chart-1))" stopOpacity={0.3} />
                                        <stop offset="100%" stopColor="hsl(var(--chart-1))" stopOpacity={0} />
                                    </linearGradient>
                                </defs>
                                {axes}
                                {ordered.map((s) => (
                                    <Area
                                        key={s.id}
                                        type="monotone"
                                        dataKey={s.id}
                                        name={s.id}
                                        stroke="hsl(var(--chart-1))"
                                        strokeWidth={2}
                                        fill={`url(#${gradientId})`}
                                        activeDot={{ r: 4, strokeWidth: 2, stroke: "hsl(var(--card))" }}
                                        connectNulls={false}
                                        isAnimationActive={!reduce}
                                        animationDuration={500}
                                    />
                                ))}
                            </AreaChart>
                        )}
                    </ResponsiveContainer>
                )}
            </div>
        </Panel>
    );
}

/** Pick the series of `key` from a timeseries payload, labelled by `labelKey` (or `fallback`). */
export function pickSeries(
    all: InfraSeries[] | undefined,
    key: string,
    labelKey?: string,
    fallback = key,
    transform?: (v: number) => number,
): ChartSeries[] {
    return (all ?? [])
        .filter((s) => s.key === key)
        .map((s) => {
            const label = labelKey ? (s.labels?.[labelKey] ?? fallback) : fallback;
            return {
                id: labelKey ? `${key}:${label}` : key,
                label,
                points: transform ? s.points.map((p) => ({ t: p.t, v: transform(p.v) })) : s.points,
            };
        });
}
