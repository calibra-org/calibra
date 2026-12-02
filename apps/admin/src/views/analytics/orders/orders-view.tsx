"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import type { StatusTone } from "#/components/StatusBadge";
import {
    DataGridCellCode,
    DataGridCellCount,
    DataGridCellDate,
    DataGridCellId,
    DataGridCellMoney,
    DataGridCellStatus,
    DataGridCellText,
} from "#/components/ui/data-grid/cells";
import { Package, ReceiptText, TrendingUp, Wallet } from "#/icons";
import { formatMoney, formatNumber } from "#/lib/format";
import { type OrdersReportRow, useOrdersReportTable, useSalesStats } from "#/lib/queries/analytics";

import { AnalyticsToolbarBar } from "../components/analytics-chrome";
import { AnalyticsHeader } from "../components/analytics-header";
import { downloadReportCsv } from "../components/export-csv";
import { ReportSeriesChart } from "../components/report-series-chart";
import { buildDelta, type ReportStat, ReportStatCards } from "../components/report-stat-cards";
import { moneyHeader, ReportTableCard, type TableColumn } from "../components/report-table-card";
import { reportQueryError } from "../lib/report-query-error";
import { salesSeries } from "../lib/series";
import { useAnalyticsParams } from "../lib/use-analytics-params";
import { reportResetKey, useReportPage } from "../lib/use-report-page";

const STATUS_TONE: Record<string, StatusTone> = {
    completed: "success",
    processing: "info",
    pending: "warning",
    on_hold: "warning",
    cancelled: "danger",
    failed: "danger",
    refunded: "neutral",
    draft: "neutral",
};

export function OrdersView() {
    const locale = useLocale() as Locale;
    const t = useTranslations("Analytics");
    const { window, compare } = useAnalyticsParams();
    const [page, setPage] = useReportPage(reportResetKey(window));
    const stats = useSalesStats(window);
    const table = useOrdersReportTable(window, { page, orderBy: "date", orderDir: "desc" });

    const statsError = reportQueryError(stats);
    const tableError = reportQueryError(table);
    const totals = stats.data?.totals;
    const prior = stats.data?.comparison?.totals;
    const cmp = compare === "previous_year" ? t("compare.vsPrevYear") : t("compare.vsPrevPeriod");
    const money = (v: number) => formatMoney(v, locale);
    const num = (v: number) => formatNumber(v, locale);

    const tiles: ReportStat[] = [
        {
            label: t("metrics.orders"),
            value: num(totals?.orders ?? 0),
            delta: buildDelta(totals?.orders ?? 0, prior?.orders, cmp),
            icon: ReceiptText,
            tone: "default",
        },
        {
            label: t("metrics.netSales"),
            value: money(totals?.net_sales ?? 0),
            delta: buildDelta(totals?.net_sales ?? 0, prior?.net_sales, cmp),
            icon: Wallet,
            tone: "success",
        },
        {
            label: t("metrics.aov"),
            value: money(totals?.avg_order_value ?? 0),
            delta: buildDelta(totals?.avg_order_value ?? 0, prior?.avg_order_value, cmp),
            icon: TrendingUp,
            tone: "success",
        },
        {
            label: t("metrics.avgItems"),
            value: num(totals?.avg_items_per_order ?? 0),
            delta: buildDelta(totals?.avg_items_per_order ?? 0, prior?.avg_items_per_order, cmp),
            icon: Package,
            tone: "info",
        },
    ];

    const columns: TableColumn<OrdersReportRow>[] = [
        {
            id: "date",
            header: t("table.date"),
            cell: (r) => <DataGridCellDate value={r.date} locale={locale} relative={false} />,
        },
        {
            id: "number",
            header: t("table.orderNumber"),
            cell: (r) => <DataGridCellId value={r.order_number} locale={locale} href={`/orders/${r.order_id}`} />,
        },
        {
            id: "status",
            header: t("table.status"),
            cell: (r) => (
                <DataGridCellStatus tone={STATUS_TONE[r.status] ?? "neutral"}>
                    {t(`orderStatus.${r.status}` as never)}
                </DataGridCellStatus>
            ),
        },
        {
            id: "customer",
            header: t("table.customer"),
            cell: (r) => (
                <span dir="auto" className="block max-w-44 [text-align:match-parent]">
                    <DataGridCellText value={r.customer} />
                </span>
            ),
        },
        {
            id: "type",
            header: t("table.customerType"),
            cell: (r) => <DataGridCellText value={t(`customerType.${r.customer_type}` as never)} />,
        },
        {
            id: "products",
            header: t("table.products"),
            lines: 2,
            cell: (r) => <ProductsCell products={r.products} locale={locale} />,
        },
        {
            id: "items",
            header: t("metrics.itemsSold"),
            cell: (r) => <DataGridCellCount value={r.items_sold} locale={locale} emphasis={false} />,
        },
        {
            id: "coupons",
            header: t("table.coupons"),
            /** Most orders use no coupon, so the cell is blank rather than a column of dashes. */
            cell: (r) =>
                r.coupons.length === 0 ? null : (
                    <span className="flex min-w-0 items-center gap-1" title={r.coupons.join("، ")}>
                        <DataGridCellCode value={r.coupons[0]} />
                        {r.coupons.length > 1 ? (
                            <span className="shrink-0 text-meta text-muted-foreground tabular-nums">
                                +{formatNumber(r.coupons.length - 1, locale)}
                            </span>
                        ) : null}
                    </span>
                ),
        },
        {
            id: "net",
            header: moneyHeader(t("metrics.netSales"), locale),
            /** The key figure (500); a refunded order says so in a dotless neutral pill beside it. */
            cell: (r) => (
                <span className="inline-flex items-center gap-1.5">
                    <DataGridCellMoney value={r.net_sales} locale={locale} unit="header" anchor signed />
                    {r.is_refunded ? (
                        <DataGridCellStatus tone="neutral" dot={false}>
                            {t("table.refunded")}
                        </DataGridCellStatus>
                    ) : null}
                </span>
            ),
        },
    ];

    return (
        <div className="flex flex-col gap-4">
            <AnalyticsHeader title={t("reports.orders")} generatedAt={stats.data?.generated_at} />

            <AnalyticsToolbarBar />

            <ReportStatCards items={tiles} {...statsError} isLoading={stats.isPending} columns={4} />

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

            <ReportTableCard<OrdersReportRow>
                title={t("reports.orders")}
                columns={columns}
                rows={table.data?.data ?? []}
                meta={table.data?.meta}
                getRowKey={(r) => r.order_id}
                isLoading={table.isPending}
                isRefetching={table.isPlaceholderData}
                {...tableError}
                onPageChange={setPage}
                onExport={() => downloadReportCsv("orders", { date_from: window.from, date_to: window.to })}
            />
        </div>
    );
}

/**
 * First product name plus a "+N" counter for the rest. The name is bidi-isolated and the counter
 * is its own element, so a Latin run at the end of a Persian name can't absorb the counter.
 */
function ProductsCell({ products, locale }: { products: string[]; locale: Locale }) {
    if (products.length === 0) return "—";
    return (
        <span title={products.join("، ")} className="flex w-56 max-w-64 items-start gap-1.5">
            {/** Wraps to two lines instead of `truncate`: an RTL ellipsis clips the visual left edge, which is mid-word inside a Latin run. */}
            <bdi className="line-clamp-2 min-w-0 break-words">{products[0]}</bdi>
            {products.length > 1 && (
                <span className="shrink-0 text-muted-foreground text-meta">+{formatNumber(products.length - 1, locale)}</span>
            )}
        </span>
    );
}
