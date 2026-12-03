"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import type { StatusTone } from "#/components/StatusBadge";
import { DataGridCellCount, DataGridCellEntity, DataGridCellStatus } from "#/components/ui/data-grid/cells";
import { Input } from "#/components/ui/input";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { Search } from "#/icons";
import { formatNumber } from "#/lib/format";
import { type StockParams, type StockReportRow, useStockReport } from "#/lib/queries/analytics";

import { AnalyticsHeader } from "../components/analytics-header";
import { downloadReportCsv } from "../components/export-csv";
import { ReportTableCard, type TableColumn, TableTotalsFooter } from "../components/report-table-card";
import { reportQueryError } from "../lib/report-query-error";

const STATUS_TONE: Record<string, StatusTone> = { instock: "success", outofstock: "danger", onbackorder: "warning" };
const STATUS_FILTERS: NonNullable<StockParams["status"]>[] = ["all", "instock", "lowstock", "outofstock", "onbackorder"];

function isStatusFilter(value: string | undefined): value is NonNullable<StockParams["status"]> {
    return STATUS_FILTERS.includes(value as NonNullable<StockParams["status"]>);
}

/** `initialStatus` (from `?status=`) picks the filter the report opens on; anything unknown opens on all. */
export function StockView({ initialStatus }: { initialStatus?: string }) {
    const locale = useLocale() as Locale;
    const t = useTranslations("Analytics");
    const [page, setPage] = useState(1);
    const [q, setQ] = useState("");
    const [status, setStatus] = useState<NonNullable<StockParams["status"]>>(
        isStatusFilter(initialStatus) ? initialStatus : "all",
    );
    const report = useStockReport({ page, q: q || undefined, status, orderBy: "name", orderDir: "asc" });
    const num = (v: number) => formatNumber(v, locale);
    const counts = report.data?.counts;

    const columns: TableColumn<StockReportRow>[] = [
        {
            id: "name",
            header: t("table.productVariation"),
            /** The product over its SKU; the SKU column folds in. */
            lines: 2,
            cell: (r) => (
                <div className="w-72 max-w-80 min-w-0">
                    <DataGridCellEntity
                        name={r.name}
                        href={`/products/${r.product_id}`}
                        secondary={r.sku ? <bdi dir="ltr">{r.sku}</bdi> : undefined}
                    />
                </div>
            ),
        },
        {
            id: "status",
            header: t("table.status"),
            cell: (r) => (
                <DataGridCellStatus tone={STATUS_TONE[r.status] ?? "neutral"}>
                    {t(`stockStatus.${r.status}` as never)}
                </DataGridCellStatus>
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
            <AnalyticsHeader title={t("reports.stock")} subtitle={t("stockAsOfNow")} freshness={false} />

            <ReportTableCard<StockReportRow>
                toolbar={
                    <div className="flex flex-wrap items-center gap-2">
                        <SegmentedControl
                            aria-label={t("reports.stock")}
                            value={status}
                            onValueChange={(value) => {
                                setStatus(value);
                                setPage(1);
                            }}
                        >
                            {STATUS_FILTERS.map((value) => (
                                <SegmentedControlItem key={value} value={value}>
                                    {t(`stockFilter.${value}` as never)}
                                </SegmentedControlItem>
                            ))}
                        </SegmentedControl>
                        <div className="relative w-60 max-w-full">
                            <Search
                                className="absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                                aria-hidden="true"
                            />
                            <Input
                                value={q}
                                onChange={(e) => {
                                    setQ(e.target.value);
                                    setPage(1);
                                }}
                                placeholder={t("searchProducts")}
                                className="h-7 ps-8"
                            />
                        </div>
                    </div>
                }
                columns={columns}
                rows={report.data?.data ?? []}
                meta={report.data?.meta}
                getRowKey={(r) => r.inventory_id}
                isLoading={report.isPending}
                isRefetching={report.isPlaceholderData}
                {...reportQueryError(report)}
                onPageChange={setPage}
                onExport={() => downloadReportCsv("stock", { status, q: q || undefined })}
                footer={
                    counts ? (
                        <TableTotalsFooter>
                            <span>{t("stockCounts.total", { n: num(counts.total) })}</span>
                            <span>{t("stockCounts.instock", { n: num(counts.instock) })}</span>
                            <span>{t("stockCounts.lowstock", { n: num(counts.lowstock) })}</span>
                            <span>{t("stockCounts.outofstock", { n: num(counts.outofstock) })}</span>
                            <span>{t("stockCounts.onbackorder", { n: num(counts.onbackorder) })}</span>
                        </TableTotalsFooter>
                    ) : undefined
                }
            />
        </div>
    );
}
