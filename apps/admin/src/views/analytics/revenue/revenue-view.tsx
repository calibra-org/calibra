"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { DataGridCellCount, DataGridCellMoney } from "#/components/ui/data-grid/cells";
import { BadgePercent, HandCoins, Receipt, TrendingUp, Truck, Undo2, Wallet } from "#/icons";
import { formatMoney, formatNumber } from "#/lib/format";
import { type RevenueReportRow, useRevenueTable, useSalesStats } from "#/lib/queries/analytics";

import { AnalyticsToolbarBar } from "../components/analytics-chrome";
import { AnalyticsHeader } from "../components/analytics-header";
import { downloadReportCsv } from "../components/export-csv";
import { ReportSeriesChart } from "../components/report-series-chart";
import { buildDelta, type ReportStat, ReportStatCards } from "../components/report-stat-cards";
import { moneyHeader, ReportTableCard, type TableColumn, TableTotalsFooter } from "../components/report-table-card";
import { reportQueryError } from "../lib/report-query-error";
import { formatBucketLabel } from "../lib/report-range";
import { salesSeries } from "../lib/series";
import { useAnalyticsParams } from "../lib/use-analytics-params";
import { reportResetKey, useReportPage } from "../lib/use-report-page";

export function RevenueView() {
    const locale = useLocale() as Locale;
    const t = useTranslations("Analytics");
    const { window, compare, interval } = useAnalyticsParams();
    const [page, setPage] = useReportPage(reportResetKey(window));
    const stats = useSalesStats(window);
    const table = useRevenueTable(window, { page });

    const statsError = reportQueryError(stats);
    const tableError = reportQueryError(table);
    const totals = stats.data?.totals;
    const prior = stats.data?.comparison?.totals;
    const cmp = compare === "previous_year" ? t("compare.vsPrevYear") : t("compare.vsPrevPeriod");
    const money = (v: number) => formatMoney(v, locale);

    const tiles: ReportStat[] = [
        {
            label: t("metrics.grossSales"),
            value: money(totals?.gross_sales ?? 0),
            delta: buildDelta(totals?.gross_sales ?? 0, prior?.gross_sales, cmp),
            icon: TrendingUp,
            tone: "success",
        },
        {
            label: t("metrics.returns"),
            value: money(totals?.returns ?? 0),
            delta: buildDelta(totals?.returns ?? 0, prior?.returns, cmp),
            icon: Undo2,
            tone: "danger",
        },
        {
            label: t("metrics.coupons"),
            value: money(totals?.coupons ?? 0),
            delta: buildDelta(totals?.coupons ?? 0, prior?.coupons, cmp),
            icon: BadgePercent,
            tone: "warning",
        },
        {
            label: t("metrics.netSales"),
            value: money(totals?.net_sales ?? 0),
            delta: buildDelta(totals?.net_sales ?? 0, prior?.net_sales, cmp),
            icon: Wallet,
            tone: "success",
        },
        {
            label: t("metrics.taxes"),
            value: money(totals?.taxes ?? 0),
            delta: buildDelta(totals?.taxes ?? 0, prior?.taxes, cmp),
            icon: Receipt,
            tone: "info",
        },
        {
            label: t("metrics.shipping"),
            value: money(totals?.shipping ?? 0),
            delta: buildDelta(totals?.shipping ?? 0, prior?.shipping, cmp),
            icon: Truck,
            tone: "neutral",
        },
        {
            label: t("metrics.totalSales"),
            value: money(totals?.total_sales ?? 0),
            delta: buildDelta(totals?.total_sales ?? 0, prior?.total_sales, cmp),
            icon: HandCoins,
            tone: "success",
        },
    ];

    /** Bare digits under headers that name the unit once; net sales is the row's key figure (500). */
    const moneyColumn = (id: string, label: string, pick: (r: RevenueReportRow) => number, anchor = false) => ({
        id,
        header: moneyHeader(label, locale),
        cell: (r: RevenueReportRow) => <DataGridCellMoney value={pick(r)} locale={locale} unit="header" anchor={anchor} />,
    });
    const columns: TableColumn<RevenueReportRow>[] = [
        {
            id: "date",
            header: t("table.date"),
            /** One row per bucket: the day, or the days the week / month holds («۱ – ۷ آذر ۱۴۰۵»). */
            cell: (r) => <span className="truncate tabular-nums">{formatBucketLabel(r.date, r.date_end, interval, locale)}</span>,
        },
        {
            id: "orders",
            header: t("metrics.orders"),
            cell: (r) => <DataGridCellCount value={r.orders} locale={locale} emphasis={false} />,
        },
        moneyColumn("gross", t("metrics.grossSales"), (r) => r.gross_sales),
        moneyColumn("returns", t("metrics.returns"), (r) => r.returns),
        moneyColumn("coupons", t("metrics.coupons"), (r) => r.coupons),
        moneyColumn("net", t("metrics.netSales"), (r) => r.net_sales, true),
        moneyColumn("taxes", t("metrics.taxes"), (r) => r.taxes),
        moneyColumn("shipping", t("metrics.shipping"), (r) => r.shipping),
        moneyColumn("total", t("metrics.totalSales"), (r) => r.total_sales),
    ];

    return (
        <div className="flex flex-col gap-4">
            <AnalyticsHeader title={t("reports.revenue")} generatedAt={stats.data?.generated_at} />

            <AnalyticsToolbarBar />

            <ReportStatCards items={tiles} {...statsError} isLoading={stats.isPending} columns={7} />

            <ReportSeriesChart
                title={t("metrics.grossSales")}
                data={salesSeries(stats.data, "gross_sales")}
                kind="money"
                currentLabel={t("metrics.grossSales")}
                compareLabel={cmp}
                showCompare={compare !== "none"}
                isLoading={stats.isPending}
                {...statsError}
            />

            <ReportTableCard<RevenueReportRow>
                title={t("reports.revenue")}
                columns={columns}
                rows={table.data?.data ?? []}
                meta={table.data?.meta}
                getRowKey={(r) => r.date}
                isLoading={table.isPending}
                isRefetching={table.isPlaceholderData}
                {...tableError}
                onPageChange={setPage}
                onExport={() =>
                    downloadReportCsv("revenue", {
                        date_from: window.from,
                        date_to: window.to,
                        interval: window.interval,
                        calendar: window.calendar,
                    })
                }
                footer={
                    table.data?.totals ? (
                        <TableTotalsFooter>
                            <span className="font-medium">{t("totalsLabel")}</span>
                            <span>
                                {t("metrics.netSales")}: {money(table.data.totals.net_sales)}
                            </span>
                            <span>
                                {t("metrics.totalSales")}: {money(table.data.totals.total_sales)}
                            </span>
                            <span>
                                {t("metrics.orders")}: {formatNumber(table.data.totals.orders, locale)}
                            </span>
                        </TableTotalsFooter>
                    ) : undefined
                }
            />
        </div>
    );
}
