"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { DataGridCellCount, DataGridCellEntity } from "#/components/ui/data-grid/cells";
import { Package, ReceiptText, Wallet } from "#/icons";
import { formatMoney, formatNumber } from "#/lib/format";
import { type CategoriesReportRow, useCategoriesReportTable, useSalesStats } from "#/lib/queries/analytics";

import { AnalyticsToolbarBar } from "../components/analytics-chrome";
import { AnalyticsHeader } from "../components/analytics-header";
import { downloadReportCsv } from "../components/export-csv";
import { ReportSeriesChart } from "../components/report-series-chart";
import { buildDelta, type ReportStat, ReportStatCards } from "../components/report-stat-cards";
import { moneyHeader, ReportTableCard, ShareCell, type TableColumn } from "../components/report-table-card";
import { reportQueryError } from "../lib/report-query-error";
import { salesSeries } from "../lib/series";
import { useAnalyticsParams } from "../lib/use-analytics-params";
import { reportResetKey, useReportPage } from "../lib/use-report-page";

export function CategoriesView() {
    const locale = useLocale() as Locale;
    const t = useTranslations("Analytics");
    const { window, compare } = useAnalyticsParams();
    const [page, setPage] = useReportPage(reportResetKey(window));
    const stats = useSalesStats(window);
    const table = useCategoriesReportTable(window, { page, orderBy: "items_sold", orderDir: "desc" });

    const statsError = reportQueryError(stats);
    const tableError = reportQueryError(table);
    const totals = stats.data?.totals;
    const prior = stats.data?.comparison?.totals;
    const cmp = compare === "previous_year" ? t("compare.vsPrevYear") : t("compare.vsPrevPeriod");
    const money = (v: number) => formatMoney(v, locale);
    const num = (v: number) => formatNumber(v, locale);

    const tiles: ReportStat[] = [
        {
            label: t("metrics.itemsSold"),
            value: num(totals?.items_sold ?? 0),
            delta: buildDelta(totals?.items_sold ?? 0, prior?.items_sold, cmp),
            icon: Package,
            tone: "info",
        },
        {
            label: t("metrics.netSales"),
            value: money(totals?.net_sales ?? 0),
            delta: buildDelta(totals?.net_sales ?? 0, prior?.net_sales, cmp),
            icon: Wallet,
            tone: "success",
        },
        {
            label: t("metrics.orders"),
            value: num(totals?.orders ?? 0),
            delta: buildDelta(totals?.orders ?? 0, prior?.orders, cmp),
            icon: ReceiptText,
            tone: "default",
        },
    ];

    const columns: TableColumn<CategoriesReportRow>[] = [
        { id: "name", header: t("table.category"), cell: (r) => <DataGridCellEntity name={r.name} anchor={false} /> },
        { id: "items", header: t("metrics.itemsSold"), cell: (r) => <DataGridCellCount value={r.items_sold} locale={locale} /> },
        {
            id: "net",
            header: moneyHeader(t("metrics.netSales"), locale),
            /** The amount over its share of the window's net sales. */
            lines: 2,
            cell: (r) => <ShareCell value={r.net_sales} total={totals?.net_sales ?? 0} locale={locale} />,
        },
        {
            id: "products",
            header: t("table.productsCount"),
            cell: (r) => <DataGridCellCount value={r.products} locale={locale} emphasis={false} />,
        },
        {
            id: "orders",
            header: t("metrics.orders"),
            cell: (r) => <DataGridCellCount value={r.orders} locale={locale} emphasis={false} />,
        },
    ];

    return (
        <div className="flex flex-col gap-4">
            <AnalyticsHeader title={t("reports.categories")} generatedAt={stats.data?.generated_at} />

            <AnalyticsToolbarBar />

            <ReportStatCards items={tiles} {...statsError} isLoading={stats.isPending} columns={3} />

            <ReportSeriesChart
                title={t("metrics.itemsSold")}
                data={salesSeries(stats.data, "items_sold")}
                kind="number"
                currentLabel={t("metrics.itemsSold")}
                compareLabel={cmp}
                showCompare={compare !== "none"}
                isLoading={stats.isPending}
                {...statsError}
            />

            <ReportTableCard<CategoriesReportRow>
                title={t("reports.categories")}
                columns={columns}
                rows={table.data?.data ?? []}
                meta={table.data?.meta}
                getRowKey={(r) => r.category_id}
                isLoading={table.isPending}
                isRefetching={table.isPlaceholderData}
                {...tableError}
                onPageChange={setPage}
                onExport={() => downloadReportCsv("categories", { date_from: window.from, date_to: window.to })}
            />
        </div>
    );
}
