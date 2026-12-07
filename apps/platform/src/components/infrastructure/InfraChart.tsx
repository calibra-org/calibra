"use client";

import { lazyComponent } from "@raayti/panel-kit/lazy-module";
import { useTranslations } from "next-intl";
import { type ReactNode, useMemo } from "react";

import { domainTop, niceCeil, onScale, worstOf } from "#/components/charts/severity";
import { SeverityMarker } from "#/components/charts/SeverityMarker";
import { Panel } from "#/components/Panel";
import { Skeleton } from "#/components/ui/skeleton";
import type { InfraRange, InfraSeries, InfraThreshold } from "#/lib/types";
import { cn } from "#/lib/utils";

import type { PlotProps } from "./InfraPlot";
import { LevelPill } from "./shared";

/**
 * recharts (+ d3) is the console's heaviest dependency: the plot is its own chunk, downloaded
 * beside hydration instead of inside it. The fallback holds the plot's box, so nothing moves when
 * it draws. Client-only: the chart draws nothing until it measures its container anyway.
 * `lazyComponent`, not `next/dynamic`: nothing suspends, so the plot is not held back by React's
 * fallback-reveal throttle once its data is in.
 */
const LazyPlot = lazyComponent(
    () => import("./InfraPlot").then((m) => m.InfraPlot),
    () => <Skeleton className="h-full w-full" />,
    { preload: true },
);

/** The lazy plot in a box of the plot's own height (`h-52`, or `h-32` for a small multiple). */
function Plot(props: PlotProps) {
    return (
        <div className={cn("w-full", props.height)}>
            <LazyPlot {...props} />
        </div>
    );
}

/** The legend swatches of the fixed categorical order (`--viz-*`, the plot's `SLOTS`). */
const SWATCH = ["bg-viz-1", "bg-viz-2", "bg-viz-3", "bg-viz-4", "bg-viz-5"];

/** Server bucket width per range (`RANGES` in the api's samples service). */
const STEP_MS: Record<InfraRange, number> = { "1h": 60_000, "24h": 900_000, "7d": 7_200_000 };

export interface ChartSeries {
    id: string;
    label: string;
    points: InfraSeries["points"];
}

export type Row = Record<string, number | null>;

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
    const t = useTranslations("Monitoring");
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
                {onScale(value, top) ? null : <span className="ms-1 text-faint">{t("severity.offScale")}</span>}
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
 * Hovering shows a crosshair tooltip with every value at that bucket. Ticks and tooltip follow the
 * locale (English on the Infrastructure page; Persian digits + Jalali dates on the shop page under
 * `fa`). With no samples yet the plot area says so.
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
    const t = useTranslations("Monitoring");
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
            <div className="grid h-52 place-items-center rounded-md border border-border-subtle border-dashed px-4 text-center text-muted-foreground text-sm">
                {emptyText ?? t("noSamples")}
            </div>
        );
    } else if (faceted) {
        body = (
            <div className="@container">
                <div className="grid gap-x-4 gap-y-3 @md:grid-cols-2 @4xl:grid-cols-3">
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
