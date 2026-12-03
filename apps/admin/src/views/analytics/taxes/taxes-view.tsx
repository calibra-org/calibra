"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { DataGridCellCode, DataGridCellCount, DataGridCellMoney } from "#/components/ui/data-grid/cells";
import { Landmark, Receipt, ReceiptText, Truck } from "#/icons";
import { formatMoney, formatNumber, formatPercent } from "#/lib/format";
import { type TaxesReportRow, useSalesStats, useTaxesReportTable } from "#/lib/queries/analytics";

import { AnalyticsToolbarBar } from "../components/analytics-chrome";
import { AnalyticsHeader } from "../components/analytics-header";
import { downloadReportCsv } from "../components/export-csv";
import { ReportSeriesChart } from "../components/report-series-chart";
import { buildDelta, type ReportStat, ReportStatCards } from "../components/report-stat-cards";
import { moneyHeader, ReportTableCard, type TableColumn, TableTotalsFooter } from "../components/report-table-card";
import { reportQueryError } from "../lib/report-query-error";
import { salesSeries } from "../lib/series";
import { useAnalyticsParams } from "../lib/use-analytics-params";
import { reportResetKey, useReportPage } from "../lib/use-report-page";

export function TaxesView() {
    const locale = useLocale() as Locale;
    const t = useTranslations("Analytics");
    const { window, compare } = useAnalyticsParams();
    const [page, setPage] = useReportPage(reportResetKey(window));
    const stats = useSalesStats(window);
    const table = useTaxesReportTable(window, { page, orderBy: "total_tax", orderDir: "desc" });

    const statsError = reportQueryError(stats);
    const tableError = reportQueryError(table);
    const totals = stats.data?.totals;
    const prior = stats.data?.comparison?.totals;
    const cmp = compare === "previous_year" ? t("compare.vsPrevYear") : t("compare.vsPrevPeriod");
    const money = (v: number) => formatMoney(v, locale);
    const num = (v: number) => formatNumber(v, locale);

    const tiles: ReportStat[] = [
        {
            label: t("metrics.totalTax"),
            value: money(totals?.taxes ?? 0),
            delta: buildDelta(totals?.taxes ?? 0, prior?.taxes, cmp),
            icon: Landmark,
            tone: "info",
        },
        {
            label: t("metrics.orderTax"),
            value: money(totals?.order_tax ?? 0),
            delta: buildDelta(totals?.order_tax ?? 0, prior?.order_tax, cmp),
            icon: Receipt,
            tone: "neutral",
        },
        {
            label: t("metrics.shippingTax"),
            value: money(totals?.shipping_tax ?? 0),
            delta: buildDelta(totals?.shipping_tax ?? 0, prior?.shipping_tax, cmp),
            icon: Truck,
            tone: "neutral",
        },
        {
            label: t("metrics.orders"),
            value: num(totals?.orders ?? 0),
            delta: buildDelta(totals?.orders ?? 0, prior?.orders, cmp),
            icon: ReceiptText,
            tone: "default",
        },
    ];

    const columns: TableColumn<TaxesReportRow>[] = [
        { id: "code", header: t("table.taxCode"), cell: (r) => <DataGridCellCode value={r.code} identity /> },
        {
            id: "rate",
            header: t("table.rate"),
            cell: (r) => <span className="text-ui tabular-nums">{formatPercent(r.rate, locale)}</span>,
        },
        {
            id: "orders",
            header: t("metrics.orders"),
            cell: (r) => <DataGridCellCount value={r.orders} locale={locale} emphasis={false} />,
        },
        {
            id: "total",
            header: moneyHeader(t("metrics.totalTax"), locale),
            cell: (r) => <DataGridCellMoney value={r.total_tax} locale={locale} unit="header" anchor />,
        },
        {
            id: "order",
            header: moneyHeader(t("metrics.orderTax"), locale),
            cell: (r) => <DataGridCellMoney value={r.order_tax} locale={locale} unit="header" />,
        },
        {
            id: "shipping",
            header: moneyHeader(t("metrics.shippingTax"), locale),
            cell: (r) => <DataGridCellMoney value={r.shipping_tax} locale={locale} unit="header" />,
        },
    ];

    return (
        <div className="flex flex-col gap-4">
            <AnalyticsHeader title={t("reports.taxes")} generatedAt={stats.data?.generated_at} />

            <AnalyticsToolbarBar />

            <ReportStatCards items={tiles} {...statsError} isLoading={stats.isPending} columns={4} />

            <ReportSeriesChart
                title={t("metrics.totalTax")}
                data={salesSeries(stats.data, "taxes")}
                kind="money"
                currentLabel={t("metrics.totalTax")}
                compareLabel={cmp}
                showCompare={compare !== "none"}
                isLoading={stats.isPending}
                {...statsError}
            />

            <ReportTableCard<TaxesReportRow>
                title={t("reports.taxes")}
                columns={columns}
                rows={table.data?.data ?? []}
                meta={table.data?.meta}
                getRowKey={(r) => r.code}
                isLoading={table.isPending}
                isRefetching={table.isPlaceholderData}
                {...tableError}
                onPageChange={setPage}
                onExport={() => downloadReportCsv("taxes", { date_from: window.from, date_to: window.to })}
                footer={
                    /**
                     * The rows are tax charged per rate, before refunds; the «مجموع مالیات» tile is net of
                     * the tax handed back on refunds in the window. This line reconciles the two.
                     */
                    totals !== undefined && Number(totals.returns_tax) > 0 ? (
                        <TableTotalsFooter>
                            <span>
                                {t("taxesReconcile.charged", { value: money(Number(totals.taxes) + Number(totals.returns_tax)) })}
                            </span>
                            <span>{t("taxesReconcile.refunded", { value: money(Number(totals.returns_tax)) })}</span>
                            <span className="font-medium text-foreground">
                                {t("taxesReconcile.net", { value: money(Number(totals.taxes)) })}
                            </span>
                        </TableTotalsFooter>
                    ) : undefined
                }
            />
        </div>
    );
}
