"use client";

import type { Locale } from "@calibra/shared/i18n";
import { Package, ReceiptText, TrendingUp, Wallet } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { StatusBadge, type StatusTone } from "#/components/StatusBadge";
import { formatDate, formatMoney, formatNumber, formatOrderNumber } from "#/lib/format";
import { type OrdersReportRow, useOrdersReportTable, useSalesStats } from "#/lib/queries/analytics";

import { AnalyticsToolbarBar } from "../components/analytics-chrome";
import { downloadReportCsv } from "../components/export-csv";
import { FreshnessChip } from "../components/freshness-chip";
import { ReportSeriesChart } from "../components/report-series-chart";
import { buildDelta, type ReportStat, ReportStatCards } from "../components/report-stat-cards";
import { ReportTableCard, type TableColumn } from "../components/report-table-card";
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
        { id: "date", header: t("table.date"), cell: (r) => formatDate(r.date, locale), className: "whitespace-nowrap" },
        {
            id: "number",
            header: t("table.orderNumber"),
            cell: (r) => `#${formatOrderNumber(r.order_number, locale)}`,
            className: "whitespace-nowrap",
        },
        {
            id: "status",
            header: t("table.status"),
            cell: (r) => (
                <StatusBadge tone={STATUS_TONE[r.status] ?? "neutral"}>{t(`orderStatus.${r.status}` as never)}</StatusBadge>
            ),
        },
        {
            id: "customer",
            header: t("table.customer"),
            cell: (r) =>
                r.customer ? (
                    <span dir="auto" title={r.customer} className="block max-w-44 truncate [text-align:match-parent]">
                        {r.customer}
                    </span>
                ) : (
                    "—"
                ),
        },
        { id: "type", header: t("table.customerType"), cell: (r) => t(`customerType.${r.customer_type}` as never) },
        {
            id: "products",
            header: t("table.products"),
            cell: (r) => <ProductsCell products={r.products} locale={locale} />,
        },
        { id: "items", header: t("metrics.itemsSold"), cell: (r) => num(r.items_sold), className: "text-end" },
        {
            id: "coupons",
            header: t("table.coupons"),
            cell: (r) =>
                r.coupons.length > 0 ? (
                    <bdi dir="ltr" className="whitespace-nowrap font-mono text-xs">
                        {r.coupons.join(", ")}
                    </bdi>
                ) : (
                    "—"
                ),
        },
        {
            id: "net",
            header: t("metrics.netSales"),
            cell: (r) => (
                <span className="inline-flex items-center gap-1.5">
                    {money(r.net_sales)}
                    {r.is_refunded && <StatusBadge tone="neutral">{t("table.refunded")}</StatusBadge>}
                </span>
            ),
            className: "text-end",
        },
    ];

    return (
        <div className="flex flex-col gap-5">
            <div className="flex items-center justify-between gap-3">
                <h1 className="font-semibold text-xl tracking-tight">{t("reports.orders")}</h1>
                <FreshnessChip generatedAt={stats.data?.generated_at} />
            </div>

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
                tone="default"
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
                <span className="shrink-0 text-muted-foreground text-xs">+{formatNumber(products.length - 1, locale)}</span>
            )}
        </span>
    );
}
