"use client";

import { FillPage } from "@raayti/panel-kit";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useMemo, useState } from "react";

import type { StatusTone } from "#/components/StatusBadge";
import { Button } from "#/components/ui/button";
import { type ColumnDef, DataTable, DEFAULT_LIMIT_OPTIONS } from "#/components/ui/data-grid";
import { DataGridCellCount, DataGridCellEntity, DataGridCellStatus } from "#/components/ui/data-grid/cells";
import { DataTableColumnHeader } from "#/components/ui/data-grid/data-table-column-header";
import { SearchField } from "#/components/ui/search-field";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { Download } from "#/icons";
import { formatNumber } from "#/lib/format";
import { type StockParams, type StockReportRow, useStockReport } from "#/lib/queries/analytics";
import { type TableViewSort, useListSort } from "#/lib/table-view";

import { AnalyticsHeader } from "../components/analytics-header";
import { downloadReportCsv } from "../components/export-csv";

const STATUS_TONE: Record<string, StatusTone> = { instock: "success", outofstock: "danger", onbackorder: "warning" };
const STATUS_FILTERS: NonNullable<StockParams["status"]>[] = ["all", "instock", "lowstock", "outofstock", "onbackorder"];

function isStatusFilter(value: string | undefined): value is NonNullable<StockParams["status"]> {
    return STATUS_FILTERS.includes(value as NonNullable<StockParams["status"]>);
}

/**
 * Stock right now, as the admin data grid on a fill page: the header, tabs and filters keep their
 * height and the grid takes the rest of the viewport, scrolling inside its card under a sticky
 * header (the page itself doesn't scroll). `initialStatus` (from `?status=`) picks the filter the
 * report opens on; anything unknown opens on all.
 */
export function StockView({ initialStatus }: { initialStatus?: string }) {
    const locale = useLocale() as Locale;
    const t = useTranslations("Analytics");
    const tGrid = useTranslations("Analytics.stockGrid");
    const [page, setPage] = useState(1);
    const [limit, setLimit] = useState(25);
    const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
    const [visibility, setVisibility] = useState<Record<string, boolean>>({});
    const [q, setQ] = useState("");
    const [status, setStatus] = useState<NonNullable<StockParams["status"]>>(
        isStatusFilter(initialStatus) ? initialStatus : "all",
    );
    const [sortWire, setSortWire] = useState<TableViewSort[]>([]);
    const writeSort = useCallback((next: TableViewSort[]) => {
        setSortWire(next);
        setPage(1);
    }, []);
    /** Lowest stock first (untracked items last) unless the operator sorts by name (`default-sorts.json`, the API's own). */
    const { sort, setSort } = useListSort(sortWire, writeSort, "reports/stock");
    const report = useStockReport({
        page,
        limit,
        q: q || undefined,
        status,
        orderBy: sort.id as NonNullable<StockParams["orderBy"]>,
        orderDir: sort.direction,
    });
    const num = (v: number) => formatNumber(v, locale);
    const counts = report.data?.counts;

    const columns = useMemo<ColumnDef<StockReportRow>[]>(
        () => [
            {
                id: "name",
                header: () => (
                    <DataTableColumnHeader columnId="name" title={t("table.productVariation")} sort={sort} onSort={setSort} />
                ),
                meta: { lines: 2 },
                size: 420,
                /** The product over its SKU; the SKU column folds in. */
                cell: ({ row }) => (
                    <DataGridCellEntity
                        name={row.original.name}
                        href={`/products/${row.original.product_id}`}
                        secondary={row.original.sku ? <bdi dir="ltr">{row.original.sku}</bdi> : undefined}
                    />
                ),
            },
            {
                id: "status",
                header: t("table.status"),
                size: 150,
                cell: ({ row }) => (
                    <DataGridCellStatus tone={STATUS_TONE[row.original.status] ?? "neutral"}>
                        {t(`stockStatus.${row.original.status}` as never)}
                    </DataGridCellStatus>
                ),
            },
            {
                id: "stock",
                header: () => <DataTableColumnHeader columnId="stock" title={t("table.stock")} sort={sort} onSort={setSort} />,
                size: 120,
                cell: ({ row }) =>
                    row.original.stock === null ? (
                        <span className="text-muted-foreground">{t("stockUnknown")}</span>
                    ) : (
                        <DataGridCellCount value={row.original.stock} locale={locale} emphasis={false} />
                    ),
            },
        ],
        [t, locale, sort, setSort],
    );

    const meta = report.data?.meta;
    const filtered = status !== "all" || q !== "";

    return (
        <FillPage className="gap-4">
            <AnalyticsHeader title={t("reports.stock")} subtitle={t("stockAsOfNow")} freshness={false} />
            <DataTable<StockReportRow>
                data={report.data?.data ?? []}
                columns={columns}
                getRowId={(row) => String(row.inventory_id)}
                meta={{
                    page: meta?.page ?? page,
                    limit: meta?.limit ?? limit,
                    total: meta?.total ?? 0,
                    lastPage: meta?.lastPage ?? 1,
                }}
                limitOptions={DEFAULT_LIMIT_OPTIONS}
                onPageChange={setPage}
                onLimitChange={(next) => {
                    setLimit(next);
                    setPage(1);
                }}
                selectedIds={selected}
                onSelectedIdsChange={setSelected}
                sort={sort}
                onSortChange={setSort}
                columnVisibility={visibility}
                onColumnVisibilityChange={setVisibility}
                density="cozy"
                isLoading={report.isPending}
                isRefetching={report.isPlaceholderData}
                isError={report.isError}
                onRetry={() => void report.refetch()}
                hasActiveFilters={filtered}
                onClearFilters={() => {
                    setStatus("all");
                    setQ("");
                    setPage(1);
                }}
                emptyIllustration="products"
                toolbar={
                    <div className="flex w-full flex-wrap items-center gap-2">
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
                                    {/** Each tab carries its count (the old totals footer), so the filter shows how many it holds. */}
                                    {counts ? (
                                        <span className="ms-1.5 text-faint tabular-nums">
                                            {num(value === "all" ? counts.total : counts[value])}
                                        </span>
                                    ) : null}
                                </SegmentedControlItem>
                            ))}
                        </SegmentedControl>
                        <SearchField
                            value={q}
                            onValueChange={(next) => {
                                setQ(next);
                                setPage(1);
                            }}
                            placeholder={t("searchProducts")}
                        />
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="ms-auto"
                            onClick={() => downloadReportCsv("stock", { status, q: q || undefined })}
                        >
                            <Download aria-hidden="true" />
                            {t("export")}
                        </Button>
                    </div>
                }
                labels={{
                    empty: { title: tGrid("empty.title"), description: tGrid("empty.description") },
                    filtered: { title: tGrid("filtered.title"), description: tGrid("filtered.description") },
                    clearFiltersLabel: tGrid("clearFilters"),
                    errorTitle: tGrid("error"),
                    errorRetry: tGrid("retry"),
                    pagination: {
                        rowsPerPage: tGrid("pagination.rowsPerPage"),
                        showing: (from, to, total) =>
                            tGrid("pagination.showing", { from: num(from), to: num(to), total: num(total) }),
                        selectedOf: (n, total) => tGrid("pagination.selectedOf", { selected: num(n), total: num(total) }),
                        first: tGrid("pagination.first"),
                        previous: tGrid("pagination.previous"),
                        next: tGrid("pagination.next"),
                        last: tGrid("pagination.last"),
                        pageOf: (p, last) => tGrid("pagination.pageOf", { page: num(p), lastPage: num(last) }),
                    },
                }}
                formatNumber={num}
            />
        </FillPage>
    );
}
