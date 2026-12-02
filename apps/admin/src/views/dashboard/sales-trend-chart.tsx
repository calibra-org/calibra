"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type PointerEvent, useId, useLayoutEffect, useMemo, useRef, useState } from "react";

import { formatAxisTick } from "#/lib/format";
import type { DashboardSummary } from "#/lib/queries/dashboard";
import { cn } from "#/lib/utils";

import { niceScale, shortDay } from "./dashboard-lib";
import { useCompactMoney } from "./use-compact-money";

type SalesPoint = DashboardSummary["sales"]["series"][number];

const HEIGHT = 232;
const TOP = 12;
const BOTTOM = 28;
const START = 8;
/** Room for the value labels at the right edge (prototype: `۳۰ م` beside each gridline). */
const GUTTER = 56;
/** About how much width one date label needs, so the ticks never collide. */
const X_LABEL_SLOT = 72;

/** Watches an element's content width. */
function useWidth<T extends HTMLElement>() {
    const ref = useRef<T | null>(null);
    const [width, setWidth] = useState(0);
    useLayoutEffect(() => {
        const node = ref.current;
        if (node === null) return;
        setWidth(node.clientWidth);
        const observer = new ResizeObserver((entries) => setWidth(entries[0]?.contentRect.width ?? 0));
        observer.observe(node);
        return () => observer.disconnect();
    }, []);
    return [ref, width] as const;
}

function linePath(points: [number, number][]): string {
    return points.map(([x, y], index) => `${index === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
}

/**
 * The sales trend (prototype «روند فروش»): this period as a violet line over a soft area, the
 * previous period as a dashed grey line on the same day offsets, round gridlines with their value at
 * the right, a few evenly spaced dates under it, and a hover cursor with a tooltip naming both
 * periods. Hand-drawn SVG sized to its container: time runs left to right in both directions, like
 * every chart in the panel, so only the labels are localized.
 */
export function SalesTrendChart({ series }: { series: SalesPoint[] }) {
    const locale = useLocale() as Locale;
    const t = useTranslations("Dashboard.sales");
    const money = useCompactMoney();
    const gradientId = useId();
    const [frameRef, width] = useWidth<HTMLDivElement>();
    const [active, setActive] = useState<number | null>(null);

    const geometry = useMemo(() => {
        const plotRight = Math.max(START + 1, width - GUTTER);
        const plotBottom = HEIGHT - BOTTOM;
        const peak = Math.max(0, ...series.map((p) => Math.max(p.revenue, p.previous_revenue)));
        const scale = niceScale(peak, 3);
        const stepX = series.length > 1 ? (plotRight - START) / (series.length - 1) : 0;
        const x = (index: number) => START + index * stepX;
        const y = (value: number) => plotBottom - (value / scale.max) * (plotBottom - TOP);
        const current = series.map((p, i) => [x(i), y(p.revenue)] as [number, number]);
        const previous = series.map((p, i) => [x(i), y(p.previous_revenue)] as [number, number]);
        const gridValues: number[] = [];
        for (let v = 0; v <= scale.max + scale.step / 2; v += scale.step) gridValues.push(v);
        const every = Math.max(1, Math.ceil(series.length / Math.max(2, Math.floor((plotRight - START) / X_LABEL_SLOT))));
        const ticks = series.map((p, i) => ({ i, day: p.date })).filter(({ i }) => i % every === 0);
        return { plotRight, plotBottom, x, y, current, previous, gridValues, ticks, stepX };
    }, [series, width]);

    const onMove = (event: PointerEvent<SVGSVGElement>) => {
        if (series.length === 0 || geometry.stepX === 0) return;
        const box = event.currentTarget.getBoundingClientRect();
        const index = Math.round((event.clientX - box.left - START) / geometry.stepX);
        setActive(Math.min(series.length - 1, Math.max(0, index)));
    };

    const point = active === null ? undefined : series[active];
    const areaPath =
        geometry.current.length > 1
            ? `${linePath(geometry.current)} L${geometry.plotRight.toFixed(1)},${geometry.plotBottom} L${START},${geometry.plotBottom} Z`
            : "";
    /** The tooltip sits beside the cursor, flipping to the left half when the cursor is on the right. */
    const cursorX = active === null ? 0 : geometry.x(active);
    const flip = cursorX > width / 2;

    return (
        <div ref={frameRef} className="relative w-full" style={{ height: HEIGHT }}>
            {width > 0 ? (
                <svg
                    width={width}
                    height={HEIGHT}
                    role="img"
                    aria-label={t("chartLabel")}
                    className="block touch-pan-y select-none [direction:ltr]"
                    onPointerMove={onMove}
                    onPointerDown={onMove}
                    onPointerLeave={() => setActive(null)}
                >
                    <defs>
                        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="hsl(var(--chart-area))" />
                            <stop offset="100%" stopColor="hsl(var(--chart-area))" stopOpacity={0} />
                        </linearGradient>
                    </defs>
                    {geometry.gridValues.map((value) => (
                        <g key={value}>
                            <line
                                x1={START}
                                x2={geometry.plotRight}
                                y1={geometry.y(value)}
                                y2={geometry.y(value)}
                                className="stroke-chart-grid"
                                strokeWidth={1}
                            />
                            <text
                                x={geometry.plotRight + 10}
                                y={geometry.y(value) + 4}
                                className="fill-faint text-micro tabular-nums"
                            >
                                {formatAxisTick(value, locale, { money: true })}
                            </text>
                        </g>
                    ))}
                    {geometry.ticks.map(({ i, day }) => (
                        <text
                            key={day}
                            x={geometry.x(i)}
                            y={HEIGHT - 8}
                            textAnchor={i === 0 ? "start" : "middle"}
                            className="fill-faint text-micro"
                        >
                            {shortDay(day, locale)}
                        </text>
                    ))}
                    {areaPath !== "" && <path d={areaPath} fill={`url(#${gradientId})`} />}
                    <path
                        d={linePath(geometry.previous)}
                        fill="none"
                        strokeWidth={1.5}
                        strokeDasharray="4 4"
                        className="stroke-chart-comparison"
                    />
                    <path
                        d={linePath(geometry.current)}
                        fill="none"
                        strokeWidth={2}
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        className="stroke-chart-1"
                    />
                    {active !== null && point !== undefined && (
                        <>
                            <line
                                x1={cursorX}
                                x2={cursorX}
                                y1={TOP}
                                y2={geometry.plotBottom}
                                strokeDasharray="3 3"
                                className="stroke-border-strong"
                            />
                            <circle
                                cx={cursorX}
                                cy={geometry.y(point.revenue)}
                                r={4}
                                strokeWidth={2}
                                className="fill-card stroke-chart-1"
                            />
                        </>
                    )}
                </svg>
            ) : null}
            {active !== null && point !== undefined && (
                <div
                    aria-hidden="true"
                    className={cn(
                        "pointer-events-none absolute top-6 z-10 min-w-44 rounded-md border border-border bg-popover px-3 py-2 text-meta text-popover-foreground shadow-popover",
                    )}
                    style={flip ? { left: cursorX - 14, transform: "translateX(-100%)" } : { left: cursorX + 14 }}
                >
                    <div className="mb-1.5 text-faint">{shortDay(point.date, locale, true)}</div>
                    <div className="flex items-center gap-2">
                        <span aria-hidden="true" className="size-2 rounded-full bg-chart-1" />
                        <span className="text-muted-foreground">{t("thisPeriod")}</span>
                        <b className="ms-auto font-semibold text-foreground tabular-nums">{money.format(point.revenue)}</b>
                    </div>
                    <div className="mt-1 flex items-center gap-2">
                        <span aria-hidden="true" className="size-2 rounded-full bg-chart-comparison" />
                        <span className="text-muted-foreground">{t("previousPeriod")}</span>
                        <b className="ms-auto font-semibold text-foreground tabular-nums">
                            {money.format(point.previous_revenue)}
                        </b>
                    </div>
                </div>
            )}
        </div>
    );
}

export const SALES_CHART_HEIGHT = HEIGHT;
