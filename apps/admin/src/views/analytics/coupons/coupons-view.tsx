"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import {
    DataGridCellCode,
    DataGridCellCount,
    DataGridCellDate,
    DataGridCellEmpty,
    DataGridCellMoney,
    DataGridCellType,
} from "#/components/ui/data-grid/cells";
import { BadgePercent, HandCoins } from "#/icons";
import { formatMoney, formatNumber } from "#/lib/format";
import { type CouponsReportRow, useCouponsReportTable, useCouponsStats } from "#/lib/queries/analytics";
import type { CouponDiscountType } from "#/lib/types";
import { COUPON_TYPE_INDICATOR } from "#/views/coupons/shared/coupon-row";

import { AnalyticsToolbarBar } from "../components/analytics-chrome";
import { AnalyticsHeader } from "../components/analytics-header";
import { downloadReportCsv } from "../components/export-csv";
import { ReportSeriesChart } from "../components/report-series-chart";
import { buildDelta, type ReportStat, ReportStatCards } from "../components/report-stat-cards";
import { moneyHeader, ReportTableCard, type TableColumn } from "../components/report-table-card";
import { reportQueryError } from "../lib/report-query-error";
import { couponsSeries } from "../lib/series";
import { useAnalyticsParams } from "../lib/use-analytics-params";
import { reportResetKey, useReportPage } from "../lib/use-report-page";

export function CouponsView() {
    const locale = useLocale() as Locale;
    const t = useTranslations("Analytics");
    const { window, compare } = useAnalyticsParams();
    const [page, setPage] = useReportPage(reportResetKey(window));
    const stats = useCouponsStats(window);
    const table = useCouponsReportTable(window, { page, orderBy: "amount", orderDir: "desc" });

    const statsError = reportQueryError(stats);
    const tableError = reportQueryError(table);
    const totals = stats.data?.totals;
    const prior = stats.data?.comparison?.totals;
    const cmp = compare === "previous_year" ? t("compare.vsPrevYear") : t("compare.vsPrevPeriod");
    const money = (v: number) => formatMoney(v, locale);
    const num = (v: number) => formatNumber(v, locale);

    const tiles: ReportStat[] = [
        {
            label: t("metrics.discountedOrders"),
            value: num(totals?.discounted_orders ?? 0),
            delta: buildDelta(totals?.discounted_orders ?? 0, prior?.discounted_orders, cmp),
            icon: BadgePercent,
            tone: "warning",
        },
        {
            label: t("metrics.amount"),
            value: money(totals?.amount ?? 0),
            delta: buildDelta(totals?.amount ?? 0, prior?.amount, cmp),
            icon: HandCoins,
            tone: "warning",
        },
    ];

    const columns: TableColumn<CouponsReportRow>[] = [
        {
            id: "code",
            header: t("table.couponCode"),
            cell: (r) => (
                <DataGridCellCode value={r.code} identity href={r.coupon_id === null ? undefined : `/coupons/${r.coupon_id}`} />
            ),
        },
        {
            id: "type",
            header: t("table.type"),
            /** Neutral in reports: the tint belongs to the coupons list, where the type changes how the value reads. */
            cell: (r) =>
                r.type && r.type in COUPON_TYPE_INDICATOR ? (
                    <DataGridCellType
                        indicator={COUPON_TYPE_INDICATOR[r.type as CouponDiscountType]}
                        label={t(`couponType.${r.type}` as never)}
                        muted
                    />
                ) : (
                    <DataGridCellEmpty />
                ),
        },
        {
            id: "orders",
            header: t("metrics.orders"),
            cell: (r) => <DataGridCellCount value={r.orders} locale={locale} />,
        },
        {
            id: "amount",
            header: moneyHeader(t("table.amountDiscounted"), locale),
            cell: (r) => <DataGridCellMoney value={r.amount} locale={locale} unit="header" />,
        },
        {
            id: "created",
            header: t("table.created"),
            cell: (r) => <DataGridCellDate value={r.created_at} locale={locale} relative={false} />,
        },
        {
            id: "expires",
            header: t("table.expires"),
            cell: (r) => <DataGridCellDate value={r.expires_at} locale={locale} relative={false} />,
        },
    ];

    return (
        <div className="flex flex-col gap-4">
            <AnalyticsHeader title={t("reports.coupons")} generatedAt={stats.data?.generated_at} />

            <AnalyticsToolbarBar />

            <ReportStatCards items={tiles} {...statsError} isLoading={stats.isPending} columns={2} />

            <ReportSeriesChart
                title={t("metrics.discountedOrders")}
                data={couponsSeries(stats.data, "discounted_orders")}
                kind="number"
                currentLabel={t("metrics.discountedOrders")}
                compareLabel={cmp}
                showCompare={compare !== "none"}
                isLoading={stats.isPending}
                {...statsError}
            />

            <ReportTableCard<CouponsReportRow>
                title={t("reports.coupons")}
                columns={columns}
                rows={table.data?.data ?? []}
                meta={table.data?.meta}
                getRowKey={(r) => r.code}
                isLoading={table.isPending}
                isRefetching={table.isPlaceholderData}
                {...tableError}
                onPageChange={setPage}
                onExport={() => downloadReportCsv("coupons", { date_from: window.from, date_to: window.to })}
            />
        </div>
    );
}
