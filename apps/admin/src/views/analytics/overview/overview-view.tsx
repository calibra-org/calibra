"use client";

import type { Locale } from "@calibra/shared/i18n";
import { Boxes, Package, ReceiptText, TrendingUp, Wallet } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { CardContent, CardHeader, CardRoot, CardTitle } from "#/components/ui/card";
import { Skeleton } from "#/components/ui/skeleton";
import { formatMoney, formatNumber } from "#/lib/format";
import { useSalesStats, useTopCategoriesLeaderboard, useTopProductsLeaderboard } from "#/lib/queries/analytics";

import { AnalyticsToolbarBar } from "../components/analytics-chrome";
import { FreshnessChip } from "../components/freshness-chip";
import { ReportErrorState } from "../components/report-error";
import { ReportSeriesChart } from "../components/report-series-chart";
import { buildDelta, type ReportStat, ReportStatCards } from "../components/report-stat-cards";
import { type ReportErrorProps, reportQueryError } from "../lib/report-query-error";
import { salesSeries } from "../lib/series";
import { useAnalyticsParams } from "../lib/use-analytics-params";

export function OverviewView() {
    const locale = useLocale() as Locale;
    const t = useTranslations("Analytics");
    const { window, compare } = useAnalyticsParams();
    const stats = useSalesStats(window);
    const topProducts = useTopProductsLeaderboard();
    const topCategories = useTopCategoriesLeaderboard();

    const statsError = reportQueryError(stats);
    const totals = stats.data?.totals;
    const prior = stats.data?.comparison?.totals;
    const cmp = compare === "previous_year" ? t("compare.vsPrevYear") : t("compare.vsPrevPeriod");
    const money = (v: number) => formatMoney(v, locale);
    const num = (v: number) => formatNumber(v, locale);

    const tiles: ReportStat[] = [
        {
            label: t("metrics.totalSales"),
            value: money(totals?.total_sales ?? 0),
            delta: buildDelta(totals?.total_sales ?? 0, prior?.total_sales, cmp),
            icon: Wallet,
            tone: "success",
            href: "/analytics/revenue",
        },
        {
            label: t("metrics.netSales"),
            value: money(totals?.net_sales ?? 0),
            delta: buildDelta(totals?.net_sales ?? 0, prior?.net_sales, cmp),
            icon: TrendingUp,
            tone: "success",
            href: "/analytics/revenue",
        },
        {
            label: t("metrics.orders"),
            value: num(totals?.orders ?? 0),
            delta: buildDelta(totals?.orders ?? 0, prior?.orders, cmp),
            icon: ReceiptText,
            tone: "default",
            href: "/analytics/orders",
        },
        {
            label: t("metrics.productsSold"),
            value: num(totals?.products_sold ?? 0),
            delta: buildDelta(totals?.products_sold ?? 0, prior?.products_sold, cmp),
            icon: Package,
            tone: "info",
            href: "/analytics/products",
        },
        {
            label: t("metrics.variationsSold"),
            value: num(totals?.variations_sold ?? 0),
            delta: buildDelta(totals?.variations_sold ?? 0, prior?.variations_sold, cmp),
            icon: Boxes,
            tone: "info",
            href: "/analytics/products",
        },
    ];

    return (
        <div className="flex flex-col gap-5">
            <div className="flex items-center justify-between gap-3">
                <h1 className="font-semibold text-xl tracking-tight">{t("reports.overview")}</h1>
                <FreshnessChip generatedAt={stats.data?.generated_at} />
            </div>

            <AnalyticsToolbarBar />

            <ReportStatCards items={tiles} {...statsError} isLoading={stats.isPending} columns={5} />

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <ReportSeriesChart
                    title={t("metrics.orders")}
                    data={salesSeries(stats.data, "orders")}
                    kind="number"
                    currentLabel={t("metrics.orders")}
                    compareLabel={cmp}
                    showCompare={compare !== "none"}
                    isLoading={stats.isPending}
                    {...statsError}
                />
                <ReportSeriesChart
                    title={t("metrics.netSales")}
                    data={salesSeries(stats.data, "net_sales")}
                    kind="money"
                    currentLabel={t("metrics.netSales")}
                    compareLabel={cmp}
                    showCompare={compare !== "none"}
                    isLoading={stats.isPending}
                    {...statsError}
                />
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <Leaderboard
                    title={t("leaderboards.topProducts")}
                    isLoading={topProducts.isPending}
                    {...reportQueryError(topProducts)}
                    rows={byUnits(topProducts.data?.data ?? []).map((r) => ({ name: r.name, value: num(r.units) }))}
                    valueLabel={t("leaderboards.units")}
                />
                <Leaderboard
                    title={t("leaderboards.topCategories")}
                    isLoading={topCategories.isPending}
                    {...reportQueryError(topCategories)}
                    rows={byUnits(topCategories.data?.data ?? []).map((r) => ({ name: r.name, value: num(r.units) }))}
                    valueLabel={t("leaderboards.units")}
                />
            </div>
        </div>
    );
}

/**
 * The API ranks leaderboards by revenue, but the card shows unit counts only — re-rank by the
 * displayed metric so the list reads as sorted.
 */
function byUnits<T extends { units: number }>(rows: readonly T[]): T[] {
    return rows.toSorted((a, b) => b.units - a.units);
}

/** Placeholder rows while a leaderboard loads — matches the default `limit` of 5. */
const LEADERBOARD_ROW_KEYS = ["r1", "r2", "r3", "r4", "r5"] as const;

function Leaderboard({
    title,
    rows,
    valueLabel,
    isLoading,
    isError = false,
    onRetry,
    isRetrying,
}: {
    title: string;
    rows: { name: string; value: string }[];
    valueLabel: string;
    isLoading: boolean;
} & ReportErrorProps) {
    const t = useTranslations("Analytics");
    const locale = useLocale() as Locale;
    return (
        <CardRoot>
            <CardHeader>
                <CardTitle className="text-base">{title}</CardTitle>
            </CardHeader>
            <CardContent>
                {isLoading ? (
                    /** One bar per leaderboard row (same 20px rows, same gap), so the card keeps its height when the rows land. */
                    <div className="flex flex-col gap-2" aria-busy="true">
                        {LEADERBOARD_ROW_KEYS.map((key) => (
                            <Skeleton key={key} className="h-5 w-full rounded" />
                        ))}
                    </div>
                ) : isError ? (
                    <ReportErrorState onRetry={onRetry} isRetrying={isRetrying} className="h-[8.25rem]" />
                ) : rows.length === 0 ? (
                    <div className="grid h-[8.25rem] place-items-center text-muted-foreground text-sm">{t("empty")}</div>
                ) : (
                    <ol className="flex flex-col gap-2">
                        {rows.map((row, index) => (
                            // oxlint-disable-next-line react/no-array-index-key -- leaderboard rows have no stable id; rank order is the key
                            <li key={`${row.name}-${index}`} className="flex items-center justify-between gap-3 text-sm">
                                <span className="flex min-w-0 items-center gap-2">
                                    <span className="grid size-5 shrink-0 place-items-center rounded bg-muted text-[0.7rem] text-muted-foreground tabular-nums">
                                        {formatNumber(index + 1, locale)}
                                    </span>
                                    <span className="truncate">{row.name || "—"}</span>
                                </span>
                                <span className="shrink-0 font-medium tabular-nums">
                                    {row.value} <span className="text-muted-foreground text-xs">{valueLabel}</span>
                                </span>
                            </li>
                        ))}
                    </ol>
                )}
            </CardContent>
        </CardRoot>
    );
}
