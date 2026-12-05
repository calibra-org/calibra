import type { CSSProperties, ReactNode } from "react";

import { cn } from "#/lib/cn";
import { adminString } from "#/mocks/admin-strings";
import { compactMoney, num, signedDelta } from "#/mocks/dashboard-format";
import { deltaPercent, operations, salesTotals, salesTrend, statuses, statusTotal } from "#/mocks/demo-shop";

import { AdminCard, Swap } from "./admin-ui";
import { HeroIcon } from "./hero-icon";

/**
 * The dashboard's middle row (`dashboard-view.tsx`): «روند فروش» beside «سفارش‌ها بر اساس وضعیت»,
 * `1.75fr / 1fr` as in the admin. Server markup only: the plot is one SVG stretched to its box
 * (`preserveAspectRatio="none"`, strokes kept at their width by `vector-effect`), and every label is
 * HTML placed by percentage, so no text is ever stretched and nothing needs measuring.
 */
export function SalesRow() {
    return (
        <div className="grid grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)] gap-4 max-md:hidden">
            <SalesTrendCard />
            <StatusCard />
        </div>
    );
}

const HEIGHT = 232;
const TOP = 12;
const BOTTOM = 28;
const START = 8;
const GUTTER = 72;
const VIEW_W = 1000;
const PLOT_H = HEIGHT - TOP - BOTTOM;
/** The axis: 0 to 3 billion Toman in billion steps (the admin's `niceScale(peak, 3)` for this data). */
const TICKS = [0, 1, 2, 3];
const AXIS_MAX = 3e9 * 10;

const x = (index: number) => (index / (salesTrend.days.length - 1)) * VIEW_W;
const y = (rial: number) => PLOT_H * (1 - rial / AXIS_MAX);
const line = (series: readonly number[]) =>
    series.map((value, index) => `${index === 0 ? "M" : "L"}${x(index).toFixed(1)},${y(value).toFixed(1)}`).join(" ");
const area = (series: readonly number[]) => `${line(series)} L${VIEW_W},${PLOT_H} L0,${PLOT_H} Z`;

/** The trend's change chip (`ChangeChip`): arrow and signed percentage, green when up. */
function ChangeChip({ percent, invert = false }: { percent: number; invert?: boolean }) {
    const up = percent >= 0;
    const good = invert ? !up : up;
    return (
        <span className={cn("inline-flex items-center gap-0.5 font-medium text-meta", good ? "text-positive" : "text-negative")}>
            <HeroIcon name={up ? "trendingUp" : "trendingDown"} className="size-3" />
            <span className="tabular-nums">{signedDelta(percent)}</span>
        </span>
    );
}

function Segmented() {
    return (
        <span className="inline-flex h-7 w-fit items-center gap-0.5 rounded-md border border-border-subtle bg-muted p-0.5">
            {[7, 14, 30, 90].map((days) => (
                <span
                    key={days}
                    className={cn(
                        "inline-flex h-full items-center justify-center rounded-[5px] px-2.5 font-medium text-ui",
                        days === 14 ? "border border-border bg-card text-foreground shadow-xs" : "text-muted-foreground",
                    )}
                >
                    {adminString("Dashboard.rangeShort", { days: num(days) })}
                </span>
            ))}
        </span>
    );
}

function SalesTrendCard() {
    const before = compactMoney(salesTotals.before);
    const after = compactMoney(salesTotals.after);
    const { current, previous } = salesTrend;
    const plotBox: CSSProperties = { top: TOP, bottom: BOTTOM, insetInlineStart: START, insetInlineEnd: GUTTER };
    return (
        <AdminCard
            title={adminString("Dashboard.sales.title")}
            subtitle={
                <span className="mt-1.5 flex min-h-7 flex-wrap items-center gap-x-2.5 gap-y-1">
                    <span className="font-semibold text-foreground-heading text-kpi tabular-nums">
                        <Swap beat="s3" before={before.amount} after={after.amount} />
                        <span className="ms-1 font-medium text-faint text-ui">{after.unit}</span>
                    </span>
                    <Swap
                        beat="s3"
                        before={<ChangeChip percent={deltaPercent(salesTotals.before, salesTotals.previous)} />}
                        after={<ChangeChip percent={deltaPercent(salesTotals.after, salesTotals.previous)} />}
                    />
                    <span className="text-faint text-meta">
                        {adminString("Dashboard.sales.vsPrevious", { days: num(salesTrend.days.length) })}
                    </span>
                </span>
            }
            action={<Segmented />}
        >
            <div className="px-5 pt-2 pb-4">
                <div className="mb-2 flex items-center gap-4 text-meta">
                    <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                        <span className="h-0.5 w-3.5 rounded-full bg-chart-1" />
                        {adminString("Dashboard.sales.thisPeriod")}
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-faint">
                        <span className="h-0 w-3.5 border-chart-comparison border-t-2 border-dashed" />
                        {adminString("Dashboard.sales.previousPeriod")}
                    </span>
                </div>
                <div className="hx-trend relative w-full [direction:ltr]" style={{ height: HEIGHT }}>
                    <svg
                        viewBox={`0 0 ${VIEW_W} ${PLOT_H}`}
                        preserveAspectRatio="none"
                        className="absolute overflow-visible"
                        style={{ ...plotBox, width: `calc(100% - ${START + GUTTER}px)`, height: PLOT_H }}
                    >
                        <defs>
                            <linearGradient id="hx-trend-area" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" style={{ stopColor: "hsl(var(--chart-area))" }} />
                                <stop offset="100%" style={{ stopColor: "hsl(var(--chart-area))", stopOpacity: 0 }} />
                            </linearGradient>
                        </defs>
                        {TICKS.map((tick) => (
                            <line
                                key={tick}
                                x1={0}
                                x2={VIEW_W}
                                y1={y(tick * 1e9 * 10)}
                                y2={y(tick * 1e9 * 10)}
                                vectorEffect="non-scaling-stroke"
                                className="stroke-chart-grid"
                                strokeWidth={1}
                            />
                        ))}
                        <g data-beat="s3">
                            <path d={area(current.before)} fill="url(#hx-trend-area)" data-v="before" />
                            <path d={area(current.after)} fill="url(#hx-trend-area)" data-v="after" />
                        </g>
                        <path
                            d={line(previous)}
                            fill="none"
                            strokeWidth={1.5}
                            strokeDasharray="4 4"
                            vectorEffect="non-scaling-stroke"
                            className="stroke-chart-comparison"
                        />
                        <g data-beat="s3">
                            {(["before", "after"] as const).map((v) => (
                                <path
                                    key={v}
                                    d={line(current[v])}
                                    fill="none"
                                    strokeWidth={2}
                                    strokeLinejoin="round"
                                    strokeLinecap="round"
                                    vectorEffect="non-scaling-stroke"
                                    className="stroke-chart-1"
                                    data-v={v}
                                />
                            ))}
                        </g>
                    </svg>
                    {TICKS.map((tick) => (
                        <span
                            key={tick}
                            className="absolute end-0.5 -translate-y-1/2 text-faint text-micro tabular-nums"
                            style={{ top: TOP + y(tick * 1e9 * 10) }}
                        >
                            {tick === 0
                                ? num(0)
                                : `${num(tick)} ${adminString("Dashboard.scale.billion", { symbol: "" }).trim()}`}
                        </span>
                    ))}
                    {salesTrend.days
                        .map((day, index) => ({ day, index }))
                        .filter(({ index }) => index % 2 === 0 || index === salesTrend.days.length - 1)
                        .filter(({ index }) => index !== salesTrend.days.length - 2)
                        .map(({ day, index }) => (
                            <span
                                key={day}
                                className={cn("absolute bottom-2 text-faint text-micro", index > 0 && "-translate-x-1/2")}
                                style={{
                                    left: `calc(${START}px + (100% - ${START + GUTTER}px) * ${index / (salesTrend.days.length - 1)})`,
                                }}
                            >
                                {num(day)} {salesTrend.month}
                            </span>
                        ))}
                </div>
            </div>
        </AdminCard>
    );
}

const SIZE = 148;
const RADIUS = 60;
const STROKE = 14;
const GAP = 3;
const STATUS_COLOR: Record<(typeof statuses)[number]["key"], string> = {
    completed: "hsl(var(--chart-status-completed))",
    processing: "hsl(var(--chart-status-processing))",
    pending: "hsl(var(--chart-status-pending))",
    cancelled: "hsl(var(--chart-status-cancelled))",
};
const share = new Intl.NumberFormat("fa-IR", { style: "percent", maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 1 });

function StatLine({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="flex min-h-9 items-center justify-between gap-3 border-border-subtle border-t py-1.5 first:border-t-0">
            <span className="text-faint">{label}</span>
            <span className="font-medium text-foreground tabular-nums">{children}</span>
        </div>
    );
}

/**
 * «سفارش‌ها بر اساس وضعیت» (`status-card.tsx`, `status-donut.tsx`): the 14px ring clockwise from
 * twelve o'clock with a 3px gap between slices, the total in the middle, the legend of count and
 * share, then the three fulfilment lines. Pointing at a slice lifts it and fades the rest (CSS only).
 */
function StatusCard() {
    const circumference = 2 * Math.PI * RADIUS;
    const centre = SIZE / 2;
    const lengths = statuses.map((slice) => (slice.count / statusTotal) * circumference);
    const arcs = statuses.map((slice, index) => ({
        ...slice,
        dash: `${Math.max(0, (lengths[index] ?? 0) - GAP).toFixed(2)} ${circumference.toFixed(2)}`,
        offset: lengths.slice(0, index).reduce((sum, value) => sum + value, 0),
    }));
    const points = (operations.cancellationRate - operations.previousCancellationRate) * 100;
    return (
        <AdminCard
            title={adminString("Dashboard.statuses.title")}
            subtitle={adminString("Dashboard.statuses.subtitle", { days: num(salesTrend.days.length) })}
        >
            <div className="@container px-5 pt-5 pb-2">
                <div className="hx-donut grid grid-cols-[148px_minmax(0,1fr)] items-center gap-6 @max-[22rem]:grid-cols-1 @max-[22rem]:gap-4">
                    <div className="relative @max-[22rem]:justify-self-center" style={{ width: SIZE, height: SIZE }}>
                        <svg viewBox={`0 0 ${SIZE} ${SIZE}`} width={SIZE} height={SIZE} className="block">
                            <circle
                                cx={centre}
                                cy={centre}
                                r={RADIUS}
                                fill="none"
                                strokeWidth={STROKE}
                                className="stroke-muted"
                            />
                            {arcs.map((arc) => (
                                <circle
                                    key={arc.key}
                                    cx={centre}
                                    cy={centre}
                                    r={RADIUS}
                                    fill="none"
                                    strokeWidth={STROKE}
                                    stroke={STATUS_COLOR[arc.key]}
                                    strokeDasharray={arc.dash}
                                    strokeDashoffset={(-arc.offset).toFixed(2)}
                                    transform={`rotate(-90 ${centre} ${centre})`}
                                    pointerEvents="stroke"
                                    data-slice={arc.key}
                                    className="hx-slice"
                                />
                            ))}
                        </svg>
                        <span className="absolute inset-0 flex flex-col items-center justify-center">
                            <span className="font-bold text-foreground-heading text-kpi tabular-nums">{num(statusTotal)}</span>
                            <span className="text-faint text-meta">{adminString("Dashboard.statuses.caption")}</span>
                        </span>
                    </div>
                    <ul className="flex flex-col gap-2 text-ui">
                        {arcs.map((arc) => (
                            <li
                                key={arc.key}
                                data-slice={arc.key}
                                className="hx-legend -mx-1.5 flex items-center gap-2 rounded-sm px-1.5 text-muted-foreground"
                            >
                                <span className="size-2 shrink-0 rounded-full" style={{ background: STATUS_COLOR[arc.key] }} />
                                <span className="truncate">{adminString(`OrderStatus.${arc.key}`)}</span>
                                <b className="ms-auto font-semibold text-foreground tabular-nums">{num(arc.count)}</b>
                                <span className="min-w-9 text-end text-faint text-meta tabular-nums">
                                    {share.format(arc.count / statusTotal)}
                                </span>
                            </li>
                        ))}
                    </ul>
                </div>
            </div>
            <div className="flex flex-col px-5 pt-1 pb-3 text-ui">
                <StatLine label={adminString("Dashboard.statuses.avgProcessing")}>
                    {adminString("Dashboard.statuses.days", { value: oneDecimal.format(operations.avgProcessingDays) })}
                </StatLine>
                <StatLine label={adminString("Dashboard.statuses.cancellationRate")}>
                    <span className="inline-flex items-center gap-2">
                        {share.format(operations.cancellationRate)}
                        <span
                            className={cn(
                                "inline-flex items-center gap-0.5 text-meta",
                                points > 0 ? "text-negative" : "text-positive",
                            )}
                        >
                            <HeroIcon name={points > 0 ? "trendingUp" : "trendingDown"} className="size-3" />
                            {signedDelta(points)}
                        </span>
                    </span>
                </StatLine>
                <StatLine label={adminString("Dashboard.statuses.overdue")}>{num(operations.overdue)}</StatLine>
            </div>
        </AdminCard>
    );
}
