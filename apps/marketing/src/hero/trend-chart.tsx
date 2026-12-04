import { TrendingUp } from "#/icons";
import { cn } from "#/lib/cn";
import { adminString } from "#/mocks/admin-strings";
import { axisTick, compactMillions, num, signedDelta } from "#/mocks/dashboard-format";
import { deltaPercent, today, trend, trendTotals } from "#/mocks/demo-shop";

import { AdminCard } from "./admin-ui";
import { linePath, niceScale, type Point } from "./chart-geometry";
import { RollingNumber } from "./rolling-number";
import { RANGE_DAYS } from "./top-products";

/**
 * The plot's box. The admin's chart measures its container; the mock's card has one width at the
 * frame's true size (the 1.75fr column of the 916px dashboard, less the card's 20px padding).
 */
const WIDTH = 532;
const HEIGHT = 232;
const TOP = 12;
const BOTTOM = 28;
const START = 8;
/** Room for the value labels at the inline end of the gridlines (the admin widens it to the longest label). */
const GUTTER = 64;
/** About how much width one date label needs, so the ticks never collide. */
const X_LABEL_SLOT = 72;

/** The windows offered by the card's switcher (`DASHBOARD_RANGES`). */
const RANGES = [7, 14, 30, 90];

/**
 * The sales trend's plot (`apps/admin/src/views/dashboard/sales-trend-chart.tsx`): this window as a
 * violet line over a soft area, the previous window dashed grey on the same day offsets, round
 * gridlines with their value at the end, a few dates under it. Hand SVG, `direction: ltr` (time runs
 * left to right in both directions). The story lifts today's point at S3: the after line and area
 * crossfade in over the before ones on one shared scale, and today's marker rises.
 */
function TrendPlot() {
    const plotRight = WIDTH - GUTTER;
    const plotBottom = HEIGHT - BOTTOM;
    const peak = Math.max(...trend.current.after, ...trend.previous);
    const scale = niceScale(peak, 3);
    const stepX = (plotRight - START) / (trend.days.length - 1);
    const x = (index: number) => START + index * stepX;
    const y = (value: number) => plotBottom - (value / scale.max) * (plotBottom - TOP);
    const line = (series: readonly number[]) => series.map((value, index) => [x(index), y(value)] as Point);
    const area = (points: Point[]) => `${linePath(points)} L${plotRight.toFixed(1)},${plotBottom} L${START},${plotBottom} Z`;
    const before = line(trend.current.before);
    const after = line(trend.current.after);
    const grid: number[] = [];
    for (let value = 0; value <= scale.max + scale.step / 2; value += scale.step) grid.push(value);
    const every = Math.ceil(trend.days.length / Math.max(2, Math.floor((plotRight - START) / X_LABEL_SLOT)));
    const last = trend.days.length - 1;

    return (
        <svg width={WIDTH} height={HEIGHT} className="block select-none [direction:ltr]">
            <defs>
                <linearGradient id="hx-trend-area" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="hsl(var(--chart-area))" />
                    <stop offset="100%" stopColor="hsl(var(--chart-area))" stopOpacity={0} />
                </linearGradient>
            </defs>
            {grid.map((value) => (
                <line
                    key={value}
                    x1={START}
                    x2={plotRight}
                    y1={y(value)}
                    y2={y(value)}
                    className="stroke-chart-grid"
                    strokeWidth={1}
                />
            ))}
            {grid.map((value) => (
                <text key={value} x={WIDTH - 2} y={y(value) + 4} textAnchor="end" className="fill-faint text-micro tabular-nums">
                    {axisTick(value)}
                </text>
            ))}
            {trend.days.map((day, index) =>
                index % every === 0 ? (
                    <text
                        key={day}
                        x={x(index)}
                        y={HEIGHT - 8}
                        textAnchor={index === 0 ? "start" : "middle"}
                        className="fill-faint text-micro"
                    >
                        {`${num(day)} ${today.month}`}
                    </text>
                ) : null,
            )}
            <path
                d={linePath(line(trend.previous))}
                fill="none"
                strokeWidth={1.5}
                strokeDasharray="4 4"
                className="stroke-chart-comparison"
            />
            <g data-beat="s3">
                <g data-v="before">
                    <path d={area(before)} fill="url(#hx-trend-area)" />
                    <path
                        d={linePath(before)}
                        fill="none"
                        strokeWidth={2}
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        className="stroke-chart-1"
                    />
                    <circle
                        cx={x(last)}
                        cy={y(trend.current.before[last] ?? 0)}
                        r={4}
                        strokeWidth={2}
                        className="fill-card stroke-chart-1"
                    />
                </g>
                <g data-v="after">
                    <path d={area(after)} fill="url(#hx-trend-area)" />
                    <path
                        d={linePath(after)}
                        fill="none"
                        strokeWidth={2}
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        className="stroke-chart-1"
                    />
                    <circle
                        cx={x(last)}
                        cy={y(trend.current.after[last] ?? 0)}
                        r={4}
                        strokeWidth={2}
                        className="fill-card stroke-chart-1"
                    />
                </g>
            </g>
        </svg>
    );
}

/**
 * «روند فروش» (`apps/admin/src/views/dashboard/sales-trend-card.tsx`): the window's total with its
 * change against the previous window, the 7 / 14 / 30 / 90 switcher (a muted track with the active
 * segment on a card pill, `packages/panel-kit/src/segmented-control`), the legend and the plot.
 */
export function SalesTrend() {
    const total = (rial: number) => compactMillions(rial).amount;
    const change = (rial: number) => signedDelta(deltaPercent(rial, trendTotals.previous));
    return (
        <AdminCard
            title={adminString("Dashboard.sales.title")}
            subtitle={
                <span className="mt-1.5 flex min-h-7 flex-wrap items-center gap-x-2.5 gap-y-1">
                    <span className="font-semibold text-foreground-heading text-kpi tabular-nums">
                        <RollingNumber
                            beat="s3"
                            before={total(trendTotals.current.before)}
                            after={total(trendTotals.current.after)}
                        />
                        <span className="ms-1 font-medium text-faint text-ui">{compactMillions(0).unit}</span>
                    </span>
                    <span className="inline-flex items-center gap-0.5 font-medium text-meta text-positive">
                        <TrendingUp className="size-3" />
                        <RollingNumber
                            beat="s3"
                            before={change(trendTotals.current.before)}
                            after={change(trendTotals.current.after)}
                        />
                    </span>
                    <span className="text-faint text-meta">
                        {adminString("Dashboard.sales.vsPrevious", { days: num(RANGE_DAYS) })}
                    </span>
                </span>
            }
            action={
                <span className="relative isolate inline-flex h-7 w-fit max-w-full items-center gap-0.5 rounded-md border border-border-subtle bg-muted p-0.5">
                    {RANGES.map((days) => (
                        <span
                            key={days}
                            className={cn(
                                "inline-flex h-full shrink-0 items-center justify-center whitespace-nowrap rounded-[5px] px-2.5 font-medium text-muted-foreground text-ui",
                                days === RANGE_DAYS && "border border-border bg-card text-foreground shadow-xs",
                            )}
                        >
                            {adminString("Dashboard.rangeShort", { days: num(days) })}
                        </span>
                    ))}
                </span>
            }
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
                <TrendPlot />
            </div>
        </AdminCard>
    );
}
