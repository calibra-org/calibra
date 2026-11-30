"use client";

import type { Locale } from "@calibra/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useMemo, useState } from "react";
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
import { Button } from "#/components/ui/button";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { Skeleton } from "#/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { ArrowDown, ArrowUp, Gauge, Info, Minus } from "#/icons";
import { formatDate, formatNumber, formatPercent } from "#/lib/format";
import {
    type AudienceVitalsReport,
    useAudienceVitals,
    type VitalCell,
    type VitalGroupRow,
    type VitalIntervalPoint,
    type VitalPageRow,
    type VitalSummary,
    type VitalThreshold,
} from "#/lib/queries/audience";
import { cn } from "#/lib/utils";

import { reportQueryError } from "../lib/report-query-error";
import { useAnalyticsParams } from "../lib/use-analytics-params";

import { AudienceCard } from "./audience-cards";
import { DEVICE_ICON, displayPath, isDeviceKey } from "./audience-lib";
import { ShareBar, Swatch, ViewToggle, type ViewMode } from "./share-parts";
import {
    ALL_VITALS,
    axisDisplay,
    CORE_VITALS,
    displayDigits,
    RATING_COLOR,
    RATING_ICON,
    RATING_ORDER,
    rateAgainst,
    ratingShares,
    trendCeiling,
    vitalChange,
    vitalDisplay,
    type VitalMetric,
    type VitalRating,
} from "./vitals-lib";

type T = ReturnType<typeof useTranslations<"Analytics.audience.speed">>;

/** `metric → value` as the card prints it, in the shopper-facing unit (s / ms / score). */
function useVitalFormat() {
    const locale = useLocale() as Locale;
    const t = useTranslations("Analytics.audience.speed");
    return useCallback(
        (metric: VitalMetric, value: number | null | undefined, axisCeiling?: number): string => {
            if (value === null || value === undefined) return "—";
            const display =
                axisCeiling === undefined ? vitalDisplay(metric, value) : axisDisplay(metric, value, axisCeiling);
            const digits = display.unit === "s" && axisCeiling !== undefined ? 1 : displayDigits(display);
            const text = new Intl.NumberFormat(locale === "fa" ? "fa-IR" : "en-US", {
                minimumFractionDigits: digits,
                maximumFractionDigits: digits,
            }).format(display.value);
            return t(`units.${display.unit}`, { value: text });
        },
        [locale, t],
    );
}

/** The rating word with its status shape in the status colour; the word carries the meaning, the colour supports it. */
function RatingBadge({ rating, t, className }: { rating: VitalRating | null; t: T; className?: string }) {
    if (rating === null) return null;
    const Icon = RATING_ICON[rating];
    return (
        <span
            className={cn(
                "inline-flex shrink-0 items-center gap-1 rounded-full border border-border bg-card px-2 py-0.5 font-medium text-xs",
                className,
            )}
        >
            <Icon className="size-3.5" style={{ color: RATING_COLOR[rating] }} aria-hidden="true" />
            {t(`rating.${rating}`)}
        </span>
    );
}

/** A p75 in a table cell: the value in text ink, the status shape beside it, the rating for screen readers. */
function RatedValue({ cell, t }: { cell: VitalCell | undefined; t: T }) {
    const format = useVitalFormat();
    if (!cell || cell.p75 === null || cell.rating === null) return <span className="text-muted-foreground">—</span>;
    const Icon = RATING_ICON[cell.rating];
    return (
        <span className="inline-flex items-center justify-end gap-1.5" title={t(`rating.${cell.rating}`)}>
            <Icon className="size-3.5 shrink-0" style={{ color: RATING_COLOR[cell.rating] }} aria-hidden="true" />
            <span className="tabular-nums">{format(cell.metric as VitalMetric, cell.p75)}</span>
            <span className="sr-only">{t(`rating.${cell.rating}`)}</span>
        </span>
    );
}

/** "12% faster than the previous period" (lower is better for every metric; CLS reads as stability). */
function ChangeLine({ summary, t }: { summary: VitalSummary; t: T }) {
    const locale = useLocale() as Locale;
    const change = vitalChange(summary.p75, summary.previous_p75);
    if (!change) return <span className="text-muted-foreground text-xs">{t("change.none")}</span>;
    const percent = formatPercent(Math.abs(change.percent), locale, 0);
    const stability = summary.metric === "CLS";
    if (Math.abs(change.percent) < 1) {
        return (
            <span className="inline-flex items-center gap-1 text-muted-foreground text-xs">
                <Minus className="size-3.5" aria-hidden="true" />
                {t("change.same")}
            </span>
        );
    }
    const Arrow = change.percent < 0 ? ArrowDown : ArrowUp;
    const key = `${change.better ? "better" : "worse"}${stability ? "Cls" : ""}` as const;
    return (
        <span className={cn("inline-flex items-center gap-1 text-xs", change.better ? "text-success" : "text-danger")}>
            <Arrow className="size-3.5" aria-hidden="true" />
            {t(`change.${key}`, { percent })}
        </span>
    );
}

/** The rating split as a thin segmented bar (good → needs improvement → poor) and its legend with every share. */
function RatingSplit({ cell, t, compact = false }: { cell: VitalCell; t: T; compact?: boolean }) {
    const locale = useLocale() as Locale;
    const shares = ratingShares(cell);
    const label = (rating: VitalRating) => `${t(`rating.${rating}`)} ${formatPercent(shares[rating], locale, 0)}`;
    return (
        <div className="flex flex-col gap-2">
            <ShareBar
                variant="thin"
                label={t("distribution", { metric: cell.metric })}
                formatShare={(percent) => formatPercent(percent, locale, 0)}
                segments={RATING_ORDER.map((rating) => ({
                    key: rating,
                    label: t(`rating.${rating}`),
                    value: cell[rating],
                    color: RATING_COLOR[rating],
                    detail: (
                        <div className="flex flex-col gap-0.5">
                            <span className="font-semibold">{t(`rating.${rating}`)}</span>
                            <span>{t("samples", { count: formatNumber(cell[rating], locale) })}</span>
                        </div>
                    ),
                }))}
            />
            {compact ? null : (
                <ul className="flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground text-xs">
                    {RATING_ORDER.map((rating) => (
                        <li key={rating} className="flex items-center gap-1.5">
                            <Swatch color={RATING_COLOR[rating]} />
                            <span className="tabular-nums">{label(rating)}</span>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

/** One Core Web Vital: its plain-language name, the p75, the rating, the change and the rating split. */
function VitalTile({ summary, threshold, t }: { summary: VitalSummary; threshold: VitalThreshold | undefined; t: T }) {
    const format = useVitalFormat();
    const metric = summary.metric as VitalMetric;
    return (
        <li className="flex min-w-0 flex-col gap-3 rounded-lg border border-border bg-muted/30 p-4">
            <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="flex items-baseline gap-1.5">
                        <span className="font-medium text-sm">{t(`metrics.${metric}.short`)}</span>
                        <bdi dir="ltr" className="font-mono text-muted-foreground text-xs">
                            {metric}
                        </bdi>
                    </span>
                    <span className="text-muted-foreground text-xs">{t(`metrics.${metric}.hint`)}</span>
                </div>
                <RatingBadge rating={summary.rating} t={t} />
            </div>
            <span className="font-semibold text-3xl tracking-tight tabular-nums">{format(metric, summary.p75)}</span>
            <ChangeLine summary={summary} t={t} />
            <RatingSplit cell={summary} t={t} />
            {threshold ? (
                <span className="text-muted-foreground text-xs">
                    {t("thresholds", { good: format(metric, threshold.good), poor: format(metric, threshold.poor) })}
                </span>
            ) : null}
        </li>
    );
}

/** FCP / TTFB: the loading diagnostics, one compact row each. */
function DiagnosticRow({ summary, t }: { summary: VitalSummary; t: T }) {
    const format = useVitalFormat();
    const metric = summary.metric as VitalMetric;
    return (
        <li className="flex min-w-0 flex-col gap-2 rounded-lg border border-border p-3">
            <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-baseline gap-1.5">
                    <span className="truncate font-medium text-sm">{t(`metrics.${metric}.short`)}</span>
                    <bdi dir="ltr" className="font-mono text-muted-foreground text-xs">
                        {metric}
                    </bdi>
                </span>
                <span className="flex items-center gap-2">
                    <span className="font-semibold tabular-nums">{format(metric, summary.p75)}</span>
                    <RatingBadge rating={summary.rating} t={t} />
                </span>
            </div>
            <RatingSplit cell={summary} t={t} compact />
        </li>
    );
}

/**
 * The daily p75 of one metric (one series: no legend; the title names it), with the good and poor
 * thresholds as dashed reference lines labelled in text ink. Crosshair tooltip with the day's p75,
 * its rating and the measurements behind it.
 */
function VitalTrend({ intervals, thresholds, t }: { intervals: VitalIntervalPoint[]; thresholds: VitalThreshold[]; t: T }) {
    const locale = useLocale() as Locale;
    const format = useVitalFormat();
    const animation = useMountOnlyAnimation();
    const [metric, setMetric] = useState<VitalMetric>("LCP");
    const threshold = thresholds.find((row) => row.metric === metric);
    const data = useMemo(
        () => intervals.map((point) => ({ date: point.date, value: point[metric], samples: point.samples })),
        [intervals, metric],
    );
    const hasPoints = data.some((point) => point.value !== null);
    const ceiling = trendCeiling(
        data.map((point) => point.value),
        threshold?.poor ?? 0,
    );

    const renderTooltip = useCallback(
        ({ active, payload, label }: TooltipContentProps<TooltipValueType, string | number>) => {
            const point = payload?.[0]?.payload as { value: number | null; samples: number } | undefined;
            if (!active || !point || point.value === null) return null;
            const rating = threshold ? rateAgainst(point.value, threshold) : null;
            return (
                <div className="min-w-40 rounded-lg border border-border bg-popover px-3 py-2 text-popover-foreground text-xs shadow-popover">
                    <div className="mb-1 text-muted-foreground">{formatDate(String(label), locale)}</div>
                    <div className="flex items-center justify-between gap-3">
                        <bdi dir="ltr" className="font-mono">
                            {metric}
                        </bdi>
                        <span className="font-semibold tabular-nums">{format(metric, point.value)}</span>
                    </div>
                    {rating ? <RatingBadge rating={rating} t={t} className="mt-1.5" /> : null}
                    <div className="mt-1.5 text-muted-foreground">
                        {t("views", { count: formatNumber(point.samples, locale) })}
                    </div>
                </div>
            );
        },
        [format, locale, metric, t, threshold],
    );

    return (
        <section className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-col">
                    <h3 className="font-medium text-sm">{t("trend.title", { metric: t(`metrics.${metric}.short`) })}</h3>
                    <span className="text-muted-foreground text-xs">{t("trend.subtitle")}</span>
                </div>
                <SegmentedControl
                    aria-label={t("trend.metric")}
                    value={metric}
                    onValueChange={(next) => setMetric(next as VitalMetric)}
                >
                    {ALL_VITALS.map((key) => (
                        <SegmentedControlItem key={key} value={key}>
                            <bdi dir="ltr">{key}</bdi>
                        </SegmentedControlItem>
                    ))}
                </SegmentedControl>
            </div>
            {hasPoints ? (
                <ResponsiveContainer width="100%" height={220} className="[&_svg]:[direction:ltr]">
                    <LineChart data={data} margin={{ top: 12, right: 12, left: 0, bottom: 0 }}>
                        <CartesianGrid stroke="hsl(var(--border))" vertical={false} />
                        <XAxis
                            dataKey="date"
                            tickFormatter={(value: string) => formatDate(value, locale, { month: "short", day: "numeric" })}
                            tickLine={false}
                            axisLine={false}
                            tickMargin={6}
                            minTickGap={16}
                            tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
                        />
                        <YAxis
                            domain={[0, ceiling]}
                            tickFormatter={(value: number) => format(metric, value, ceiling)}
                            tickLine={false}
                            axisLine={false}
                            width={64}
                            tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
                        />
                        {threshold ? (
                            <>
                                <ReferenceLine
                                    y={threshold.good}
                                    stroke={RATING_COLOR.good}
                                    strokeDasharray="4 4"
                                    label={{
                                        value: t("trend.good"),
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
                                        value: t("trend.poor"),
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
            ) : (
                <p className="py-10 text-center text-muted-foreground text-sm">{t("trend.empty")}</p>
            )}
        </section>
    );
}

/** Core Web Vitals per slice (device or page type): views, then each p75 with its rating shape. */
function SliceTable({
    title,
    rows,
    labelFor,
    iconFor,
    t,
}: {
    title: string;
    rows: VitalGroupRow[];
    labelFor: (key: string) => string;
    iconFor?: (key: string) => React.ComponentType<React.SVGProps<SVGSVGElement>> | undefined;
    t: T;
}) {
    const locale = useLocale() as Locale;
    return (
        <section className="flex min-w-0 flex-col gap-2">
            <h3 className="font-medium text-sm">{title}</h3>
            <Table>
                <TableHeader>
                    <TableRow>
                        <TableHead>{t("table.slice")}</TableHead>
                        <TableHead className="text-end">{t("table.views")}</TableHead>
                        {CORE_VITALS.map((metric) => (
                            <TableHead key={metric} className="text-end">
                                <bdi dir="ltr">{metric}</bdi>
                            </TableHead>
                        ))}
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {rows.map((row) => {
                        const Icon = iconFor?.(row.key);
                        return (
                            <TableRow key={row.key}>
                                <TableCell>
                                    <span className="flex items-center gap-2">
                                        {Icon ? <Icon className="size-3.5 text-muted-foreground" aria-hidden="true" /> : null}
                                        {labelFor(row.key)}
                                    </span>
                                </TableCell>
                                <TableCell className="text-end tabular-nums">{formatNumber(row.views, locale)}</TableCell>
                                {CORE_VITALS.map((metric) => (
                                    <TableCell key={metric} className="text-end">
                                        <RatedValue cell={row.metrics.find((cell) => cell.metric === metric)} t={t} />
                                    </TableCell>
                                ))}
                            </TableRow>
                        );
                    })}
                </TableBody>
            </Table>
        </section>
    );
}

/** The slowest pages: ranked by their share of poor Core Web Vitals measurements. */
function WorstPages({ pages, t }: { pages: VitalPageRow[]; t: T }) {
    const locale = useLocale() as Locale;
    const tA = useTranslations("Analytics.audience");
    return (
        <section className="flex min-w-0 flex-col gap-2">
            <div className="flex flex-col">
                <h3 className="font-medium text-sm">{t("pages.title")}</h3>
                <span className="text-muted-foreground text-xs">{t("pages.subtitle")}</span>
            </div>
            {pages.length === 0 ? (
                <p className="py-6 text-center text-muted-foreground text-sm">{t("pages.empty")}</p>
            ) : (
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>{t("pages.path")}</TableHead>
                            <TableHead className="text-end">{t("table.views")}</TableHead>
                            {CORE_VITALS.map((metric) => (
                                <TableHead key={metric} className="text-end">
                                    <bdi dir="ltr">{metric}</bdi>
                                </TableHead>
                            ))}
                            <TableHead className="text-end">{t("pages.poorShare")}</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {pages.map((row) => (
                            <TableRow key={row.key}>
                                <TableCell>
                                    <span className="flex min-w-0 flex-col">
                                        <bdi dir="ltr" className="block max-w-[22rem] truncate text-sm" title={row.path}>
                                            {displayPath(row.path, tA("pages.home"))}
                                        </bdi>
                                        <span className="text-muted-foreground text-xs">{t(`pageType.${row.page_type}`)}</span>
                                    </span>
                                </TableCell>
                                <TableCell className="text-end tabular-nums">{formatNumber(row.views, locale)}</TableCell>
                                {CORE_VITALS.map((metric) => (
                                    <TableCell key={metric} className="text-end">
                                        <RatedValue cell={row.metrics.find((cell) => cell.metric === metric)} t={t} />
                                    </TableCell>
                                ))}
                                <TableCell className="text-end font-medium tabular-nums">
                                    {formatPercent(row.poor_share * 100, locale, 0)}
                                </TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            )}
        </section>
    );
}

/** Table view of the whole card: one row per metric with every figure the chart view draws. */
function MetricsTable({ metrics, t }: { metrics: VitalSummary[]; t: T }) {
    const locale = useLocale() as Locale;
    const format = useVitalFormat();
    return (
        <Table>
            <TableHeader>
                <TableRow>
                    <TableHead>{t("table.metric")}</TableHead>
                    <TableHead className="text-end">{t("table.p75")}</TableHead>
                    <TableHead className="text-end">{t("rating.good")}</TableHead>
                    <TableHead className="text-end">{t("rating.ni")}</TableHead>
                    <TableHead className="text-end">{t("rating.poor")}</TableHead>
                    <TableHead className="text-end">{t("table.samples")}</TableHead>
                    <TableHead className="text-end">{t("table.previous")}</TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {metrics.map((row) => {
                    const shares = ratingShares(row);
                    return (
                        <TableRow key={row.metric}>
                            <TableCell>
                                <span className="flex flex-col">
                                    <span>{t(`metrics.${row.metric as VitalMetric}.short`)}</span>
                                    <bdi dir="ltr" className="font-mono text-muted-foreground text-xs">
                                        {row.metric}
                                    </bdi>
                                </span>
                            </TableCell>
                            <TableCell className="text-end">
                                <RatedValue cell={row} t={t} />
                            </TableCell>
                            {RATING_ORDER.map((rating) => (
                                <TableCell key={rating} className="text-end tabular-nums">
                                    {formatPercent(shares[rating], locale, 0)}
                                </TableCell>
                            ))}
                            <TableCell className="text-end tabular-nums">{formatNumber(row.samples, locale)}</TableCell>
                            <TableCell className="text-end tabular-nums">
                                {format(row.metric as VitalMetric, row.previous_p75)}
                            </TableCell>
                        </TableRow>
                    );
                })}
            </TableBody>
        </Table>
    );
}

/**
 * The body of a Speed report (shared shape with the console's Speed tab): the three Core Web Vitals
 * tiles, the two loading diagnostics, the daily trend, device and page-type slices and the slowest
 * pages; or, in table view, every figure as a table. Ends with the sampling and method note.
 */
export function SpeedReport({ report, view }: { report: AudienceVitalsReport; view: ViewMode }) {
    const t = useTranslations("Analytics.audience.speed");
    const tA = useTranslations("Analytics.audience");
    const locale = useLocale() as Locale;
    const byMetric = (metric: VitalMetric) => report.metrics.find((row) => row.metric === metric);
    const threshold = (metric: VitalMetric) => report.thresholds.find((row) => row.metric === metric);

    return (
        <div className="flex flex-col gap-6">
            {view === "table" ? (
                <MetricsTable metrics={report.metrics} t={t} />
            ) : (
                <>
                    <ul className="grid grid-cols-1 gap-3 md:grid-cols-3">
                        {CORE_VITALS.map((metric) => {
                            const summary = byMetric(metric);
                            return summary ? (
                                <VitalTile key={metric} summary={summary} threshold={threshold(metric)} t={t} />
                            ) : null;
                        })}
                    </ul>
                    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        {(["FCP", "TTFB"] as const).map((metric) => {
                            const summary = byMetric(metric);
                            return summary ? <DiagnosticRow key={metric} summary={summary} t={t} /> : null;
                        })}
                    </ul>
                    <VitalTrend intervals={report.intervals} thresholds={report.thresholds} t={t} />
                </>
            )}
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
                <SliceTable
                    title={t("devices.title")}
                    rows={report.devices}
                    labelFor={(key) => (isDeviceKey(key) ? tA(`devices.${key}`) : key)}
                    iconFor={(key) => (isDeviceKey(key) ? DEVICE_ICON[key] : undefined)}
                    t={t}
                />
                <SliceTable
                    title={t("pageTypes.title")}
                    rows={report.page_types}
                    labelFor={(key) => t(`pageType.${key as "home"}`)}
                    t={t}
                />
            </div>
            <WorstPages pages={report.pages} t={t} />
            <ul className="flex flex-col gap-1 text-muted-foreground text-xs">
                <li className="flex items-start gap-2">
                    <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                    {report.sample_rate < 1
                        ? t("sampled", { rate: formatPercent(report.sample_rate * 100, locale, 0) })
                        : t("allSampled")}{" "}
                    {t("method")}
                </li>
                {report.exact ? null : (
                    <li className="flex items-start gap-2">
                        <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                        {t("approximate")}
                    </li>
                )}
            </ul>
        </div>
    );
}

/** Analytics → Audience → Speed: real-user Web Vitals for the report window. */
export function SpeedCard() {
    const t = useTranslations("Analytics.audience.speed");
    const { window } = useAnalyticsParams();
    const query = useAudienceVitals(window);
    const error = reportQueryError(query);
    const [view, setView] = useState<ViewMode>("chart");
    const report = query.data;

    const body = () => {
        if (query.isPending) return <Skeleton className="h-96 w-full rounded-md" />;
        if (error.isError) {
            return (
                <div className="flex flex-col items-center gap-3 py-10 text-center">
                    <span className="text-muted-foreground text-sm">{t("error")}</span>
                    <Button variant="outline" size="sm" onClick={error.onRetry} disabled={error.isRetrying}>
                        {t("retry")}
                    </Button>
                </div>
            );
        }
        if (!report?.has_data) {
            return (
                <div className="flex flex-col items-center gap-2 py-10 text-center">
                    <Gauge className="size-6 text-muted-foreground" aria-hidden="true" />
                    <span className="font-medium text-sm">{t("empty.title")}</span>
                    <span className="max-w-md text-muted-foreground text-xs">{t("empty.description")}</span>
                </div>
            );
        }
        return <SpeedReport report={report} view={view} />;
    };

    return (
        <AudienceCard
            title={t("title")}
            subtitle={t("subtitle")}
            action={report?.has_data ? <ViewToggle value={view} onChange={setView} /> : undefined}
            className={cn("transition-opacity", query.isPlaceholderData && "opacity-60")}
        >
            {body()}
        </AudienceCard>
    );
}
