"use client";

import { useReducedMotion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useId, useMemo } from "react";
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

import {
    breachStarts,
    domainTop,
    gradientStops,
    levelOf,
    niceCeil,
    onScale,
    SEVERITY_COLOR,
    worstOf,
} from "#/components/charts/severity";
import { SeverityMarker } from "#/components/charts/SeverityMarker";
import { Panel } from "#/components/Panel";
import { Skeleton } from "#/components/ui/skeleton";
import { formatDateTime } from "#/lib/format";
import type { InfraRange, InfraSeries, InfraThreshold } from "#/lib/types";
import { cn } from "#/lib/utils";

import { LevelPill } from "./primitives";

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

type Row = Record<string, number | null>;

function tickFormatter(range: InfraRange, locale: string) {
    const fmt = new Intl.DateTimeFormat(
        locale === "fa" ? "fa-IR" : "en-US",
        range === "7d" ? { weekday: "short", day: "numeric" } : { hour: "2-digit", minute: "2-digit", hour12: false },
    );
    return (ms: number) => fmt.format(new Date(ms));
}

/**
 * Rows on the full bucket grid between the first and last sample: a bucket with no sample (no
 * traffic for p95, sampler down) stays a visible gap instead of a line interpolated across it.
 */
function toRows(series: ChartSeries[], stepMs: number): Row[] {
    const byTs = new Map<number, Row>();
    for (const s of series) {
        for (const p of s.points) {
            const ts = Date.parse(p.t);
            const row = byTs.get(ts) ?? { ts };
            row[s.id] = p.v;
            byTs.set(ts, row);
        }
    }
    if (byTs.size === 0) return [];
    const stamps = [...byTs.keys()];
    const first = Math.min(...stamps);
    const last = Math.max(...stamps);
    const out: Row[] = [];
    for (let ts = first; ts <= last; ts += stepMs) out.push(byTs.get(ts) ?? { ts });
    return out;
}

/**
 * A count series (every value a whole number) gets a top that is a multiple of the tick gaps, so
 * each tick lands on a whole number instead of 0.3 jobs.
 */
function integralTop(top: number, rows: Row[], ids: string[], ticks: number, yMax?: number): number {
    if (yMax !== undefined) return top;
    const whole = rows.every((row) => ids.every((id) => row[id] === undefined || row[id] === null || Number.isInteger(row[id])));
    /** A scale under one (a ratio that happens to be all zeros) is not a count — keep it. */
    if (!whole || top < 1) return top;
    const gaps = ticks - 1;
    return Math.max(1, Math.ceil(niceCeil(top / gaps))) * gaps;
}

function maxOf(rows: Row[], ids: string[]): number {
    let max = 0;
    for (const row of rows) for (const id of ids) max = Math.max(max, row[id] ?? 0);
    return max;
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

interface PlotProps {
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
function Plot({ series, rows, range, format, top, band, height, compact = false }: PlotProps) {
    const locale = useLocale();
    const t = useTranslations("Infra");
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
                    <div className="min-w-36 rounded-lg border border-border bg-popover px-3 py-2 text-popover-foreground text-xs shadow-md">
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
            <CartesianGrid stroke="hsl(var(--border))" strokeOpacity={0.6} vertical={false} />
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

/** Legend entries for a graded chart: the series, then the warning and critical lines with their marker. */
function BandLegend({
    band,
    top,
    format,
    seriesLabel,
}: {
    band: InfraThreshold;
    top: number;
    format: (value: number) => string;
    seriesLabel?: string;
}) {
    const t = useTranslations("Infra");
    const op = band.direction === "below" ? "below" : "above";
    const item = (level: "warning" | "critical", value: number) => (
        <li className="flex items-center gap-1.5">
            <span
                aria-hidden
                className={cn("w-3.5 border-t-[1.5px] border-dashed", level === "critical" ? "border-danger" : "border-warning")}
            />
            <SeverityMarker level={level} className="size-2.5" />
            <span>
                {t(`severity.${level}_${op}`, { value: format(value) })}
                {onScale(value, top) ? null : <span className="ms-1 text-muted-foreground/80">{t("severity.offScale")}</span>}
            </span>
        </li>
    );
    return (
        <ul className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground text-xs">
            {seriesLabel ? (
                <li className="flex items-center gap-1.5">
                    <span aria-hidden className="h-0.5 w-3 rounded-full bg-chart-1" />
                    <bdi className="text-foreground">{seriesLabel}</bdi>
                </li>
            ) : null}
            {item("warning", band.warning)}
            {item("critical", band.critical)}
        </ul>
    );
}

/**
 * One measure over time, on ONE y-axis (never dual-axis: a second measure gets its own chart).
 *
 * - A single series is a filled area in the console's chart accent.
 * - With a `band` (warning / critical, from the API's thresholds module) it becomes **severity
 *   aware**: the stretches of the line and fill past a threshold take the reserved warning /
 *   critical status colours, dashed reference lines mark both thresholds, the critical zone is
 *   hatched (a non-colour cue that survives greyscale and forced colours), a marker (triangle =
 *   warning, octagon = critical) sits where each breach starts, the tooltip spells the level out,
 *   and the header shows the worst level reached in the range. The y-scale lifts to show the
 *   warning line once the value is halfway there; a band still off scale is named in the legend.
 * - Several series without a band (containers) are 2px lines in the fixed `--viz-*` order with a
 *   legend. Several series WITH a band (disks, queues) become small multiples, one graded plot per
 *   series on a shared y-scale, so status colour never has to share a chart with series colour.
 *
 * Hovering shows a crosshair tooltip with every value at that bucket. Ticks and tooltip are
 * localized (Persian digits + Jalali dates under `fa`). With no samples yet the plot area says so.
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
    band,
    stepMs,
    emptyText,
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
    /** Warning / critical band in the series' unit (from the payload's `thresholds`). */
    band?: InfraThreshold;
    /** Bucket width when it isn't the infra sampler's (per-shop usage series). */
    stepMs?: number;
    /** Empty-state text when the default ("the sampler records one point per minute") doesn't fit. */
    emptyText?: string;
}) {
    const t = useTranslations("Infra");
    const ordered = useMemo(() => [...series].sort((a, b) => a.id.localeCompare(b.id)), [series]);
    const step = stepMs ?? STEP_MS[range];
    const rows = useMemo(() => toRows(ordered, step), [ordered, step]);
    const sampled = rows.filter((row) => Object.keys(row).length > 1).length;
    const ids = ordered.map((s) => s.id);
    const faceted = band !== undefined && ordered.length > 1;
    const top = integralTop(domainTop(maxOf(rows, ids), band, yMax, yFloor), rows, ids, faceted ? 3 : 5, yMax);
    const worst = band
        ? worstOf(
              rows.flatMap((row) => ids.map((id) => row[id])),
              band,
          )
        : "unknown";

    let body: ReactNode;
    if (loading && rows.length === 0) body = <Skeleton className="h-52 w-full" />;
    else if (sampled < 2) {
        body = (
            <div className="grid h-52 place-items-center rounded-md border border-border/60 border-dashed px-4 text-center text-muted-foreground text-sm">
                {emptyText ?? t("noSamples")}
            </div>
        );
    } else if (faceted) {
        body = (
            <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
                {ordered.map((s) => {
                    const own = worstOf(
                        rows.map((r) => r[s.id]),
                        band,
                    );
                    return (
                        <div key={s.id} className="flex min-w-0 flex-col gap-1">
                            <div className="flex items-center justify-between gap-2 text-xs">
                                <bdi className="truncate font-medium">{s.label}</bdi>
                                {own === "warning" || own === "critical" ? (
                                    <span
                                        className={cn(
                                            "inline-flex items-center gap-1 font-medium",
                                            own === "critical" ? "text-danger" : "text-warning",
                                        )}
                                    >
                                        <SeverityMarker level={own} className="size-2.5" />
                                        {t(`level.${own}`)}
                                    </span>
                                ) : null}
                            </div>
                            <Plot
                                series={[s]}
                                rows={rows}
                                range={range}
                                format={format}
                                top={top}
                                band={band}
                                height="h-32"
                                compact
                            />
                        </div>
                    );
                })}
            </div>
        );
    } else {
        body = <Plot series={ordered} rows={rows} range={range} format={format} top={top} band={band} height="h-52" />;
    }

    return (
        <Panel
            title={title}
            description={description}
            className={className}
            action={
                worst === "warning" || worst === "critical" ? (
                    <LevelPill level={worst}>{t(`severity.reached.${worst}`)}</LevelPill>
                ) : undefined
            }
        >
            {band ? (
                <BandLegend band={band} top={top} format={format} seriesLabel={faceted ? undefined : ordered[0]?.label} />
            ) : ordered.length > 1 ? (
                <ul className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground text-xs">
                    {ordered.map((s, index) => (
                        <li key={s.id} className="flex items-center gap-1.5">
                            <span aria-hidden className={cn("h-0.5 w-3 rounded-full", SWATCH[index % SWATCH.length])} />
                            <bdi className="text-foreground">{s.label}</bdi>
                        </li>
                    ))}
                </ul>
            ) : null}
            {body}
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
