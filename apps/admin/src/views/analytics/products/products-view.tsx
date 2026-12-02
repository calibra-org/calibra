"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import type { StatusTone } from "#/components/StatusBadge";
import {
    DataGridCellCount,
    DataGridCellEmpty,
    DataGridCellEntity,
    DataGridCellStatus,
    DataGridCellTags,
} from "#/components/ui/data-grid/cells";
import { Input } from "#/components/ui/input";
import { Package, ReceiptText, Search, Wallet } from "#/icons";
import { formatMoney, formatNumber } from "#/lib/format";
import { type ProductsReportRow, useProductsReportTable, useSalesStats } from "#/lib/queries/analytics";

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

/** One product status, one tone, as on the products list. */
const PRODUCT_STATUS_TONE: Record<string, StatusTone> = {
    publish: "success",
    draft: "neutral",
    pending: "warning",
    private: "info",
};

export function ProductsView() {
    const locale = useLocale() as Locale;
    const t = useTranslations("Analytics");
    const { window, compare } = useAnalyticsParams();
    const [q, setQ] = useState("");
    const [page, setPage] = useReportPage(reportResetKey(window, q));
    const stats = useSalesStats(window);
    const table = useProductsReportTable(window, { page, q: q || undefined, orderBy: "items_sold", orderDir: "desc" });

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

    const columns: TableColumn<ProductsReportRow>[] = [
        {
            id: "name",
            header: t("table.productTitle"),
            /** The product over its SKU (the SKU column folds in); items sold is the row's key figure. */
            lines: 2,
            cell: (r) => (
                <div className="w-72 max-w-80 min-w-0">
                    <DataGridCellEntity
                        name={r.name}
                        href={`/products/${r.product_id}`}
                        anchor={false}
                        secondary={r.sku ? <bdi dir="ltr">{r.sku}</bdi> : undefined}
                    />
                </div>
            ),
        },
        {
            id: "items",
            header: t("metrics.itemsSold"),
            cell: (r) => <DataGridCellCount value={r.items_sold} locale={locale} />,
        },
        {
            id: "net",
            header: moneyHeader(t("metrics.netSales"), locale),
            lines: 2,
            cell: (r) => <ShareCell value={r.net_sales} total={totals?.net_sales ?? 0} locale={locale} />,
        },
        {
            id: "orders",
            header: t("metrics.orders"),
            cell: (r) => <DataGridCellCount value={r.orders} locale={locale} emphasis={false} />,
        },
        {
            id: "categories",
            header: t("table.categories"),
            cell: (r) => <DataGridCellTags items={r.categories} locale={locale} />,
        },
        {
            id: "variations",
            header: t("table.variations"),
            cell: (r) => <DataGridCellCount value={r.variations} locale={locale} emphasis={false} blankWhenZero />,
        },
        {
            id: "status",
            header: t("table.status"),
            cell: (r) =>
                r.status ? (
                    <DataGridCellStatus tone={PRODUCT_STATUS_TONE[r.status] ?? "neutral"}>
                        {t(`productStatus.${r.status}` as never)}
                    </DataGridCellStatus>
                ) : (
                    <DataGridCellEmpty />
                ),
        },
        {
            id: "stock",
            header: t("table.stock"),
            cell: (r) =>
                r.stock === null ? (
                    <span className="text-muted-foreground">{t("stockUnknown")}</span>
                ) : (
                    <DataGridCellCount value={r.stock} locale={locale} emphasis={false} />
                ),
        },
    ];

    return (
        <div className="flex flex-col gap-4">
            <AnalyticsHeader title={t("reports.products")} generatedAt={stats.data?.generated_at} />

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

            <ReportTableCard<ProductsReportRow>
                title={t("reports.products")}
                columns={columns}
                rows={table.data?.data ?? []}
                meta={table.data?.meta}
                getRowKey={(r) => r.product_id}
                isLoading={table.isPending}
                isRefetching={table.isPlaceholderData}
                {...tableError}
                onPageChange={setPage}
                actions={
                    <div className="relative w-56">
                        <Search
                            className="absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                            aria-hidden="true"
                        />
                        <Input
                            value={q}
                            onChange={(e) => setQ(e.target.value)}
                            placeholder={t("searchProducts")}
                            aria-label={t("searchProducts")}
                            className="h-8 ps-8"
                        />
                    </div>
                }
                onExport={() => downloadReportCsv("products", { date_from: window.from, date_to: window.to, q: q || undefined })}
            />
        </div>
    );
}
