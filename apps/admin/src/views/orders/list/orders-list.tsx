"use client";

import { FillPage, OverlayTarget } from "@raayti/panel-kit";
import type { Locale } from "@raayti/shared/i18n";
import { useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { parseAsBoolean, parseAsString } from "nuqs";
import { memo, useCallback, useEffect, useMemo, useState } from "react";

import { CustomerDisplayName } from "#/components/CustomerDisplayName";
import { OrderStatusBadge } from "#/components/OrderStatusBadge";
import { PageHeader } from "#/components/PageHeader";
import { Button, IconButton } from "#/components/ui/button";
import {
    buildFilterChips,
    type ColumnDef,
    DataTable,
    DataTableToolbar,
    DataTableViewOptions,
    type DateFacetDef,
    type Row,
    useColumnState,
    useFilterPanelLabels,
    useSelectionState,
} from "#/components/ui/data-grid";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "#/components/ui/dropdown-menu";
import { toast } from "#/components/ui/toast";
import { Keyboard, MoreHorizontal, Plus } from "#/icons";
import { orderCustomerIdentity } from "#/lib/customer-display";
import { formatDateTime, formatMoney, formatNumber, formatRelativeTime, formatOrderNumber } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";
import { useExportOrders, useMarkShipped, useOrderCounts, useOrdersList } from "#/lib/queries/orders";
import {
    dateFilterValueToTableViewFilter,
    type FacetColumnMap,
    serializeDateFacetForUrl,
    type TableViewFilter,
    singleSortToTableView,
    tableViewToSingleSort,
    useDateFacetValues,
    useFacetValuesFromQuery,
    useSetFacetValue,
    useTableView,
} from "#/lib/table-view";
import type { AdminOrder } from "#/lib/types";
import { useMediaQuery } from "#/lib/use-media-query";
import { OrderExportPill } from "#/views/orders/list/order-export-pill";
import { useTrackedOrderExport } from "#/views/orders/list/use-tracked-order-export";
import { DeliverySlotChip } from "#/views/orders/shared/delivery-slot";

import { RiskFlagsRow } from "../shared/risk-flag-chip";

import { BulkActions } from "./bulk-actions";
import { buildOrderColumns } from "./columns";
import { useOrderFilters } from "./filters";
import { KeyboardHelpDialog } from "./keyboard-help-dialog";
import { orderPreviewSheet } from "./order-preview-sheet-definition";
import { usePublishOrderPreviewRows } from "./preview-rows";
import { scheduleIdle } from "./schedule-idle";
import { type StatusTabKey, StatusTabs, statusTabLabel } from "./status-tabs";
import { TrashOrderDialog } from "./trash-order-dialog";

const TABLE_ID = "orders.list";
/** Narrower than xl, where the default column set slides under the pinned actions column. Server renders as wide. */
const NARROW_QUERY = "(max-width: 1279.98px)";

/** Selection rides the start edge and row actions the end edge, so the edge shadows show when columns overflow. */
const ORDERS_DEFAULT_PINNING = { start: ["select"], end: ["actions"] };

/** Stable empty row list, so the preview-rows store isn't re-published every render while loading. */
const NO_ROWS: readonly AdminOrder[] = [];

const STATUS_TAB_VALUES: ReadonlyArray<string> = [
    "draft",
    "pending",
    "on_hold",
    "processing",
    "completed",
    "cancelled",
    "refunded",
    "failed",
];

/**
 * Facet → TableView column mapping. The toolbar's `source` facet projects onto
 * `filter[]=created_via:in:...`; `payment` projects onto `filter[]=payment_method_code_snapshot:in:...`.
 * `country` doesn't appear here because that filter requires a `whereExists` through
 * `order_addresses` the v1 runtime can't model — it rides as the controller-side `country` extra
 * (see {@link OrdersListExtras}) instead.
 */
const FACET_COLUMN_MAP: FacetColumnMap = {
    source: { field: "created_via", op: "in" },
    payment: { field: "payment_method_code_snapshot", op: "in" },
};

/**
 * {@link useTableView} options, hoisted so their identity is stable: the hook memoises `query` and
 * every setter on `initial` / `extras`, so an inline literal rebuilt them (and with them the
 * columns) on every render — each resize move, row selection and preview open.
 */
const TABLE_VIEW_OPTIONS = {
    initial: { limit: 25 },
    extras: {
        q: parseAsString.withDefault(""),
        trashed: parseAsBoolean.withDefault(false),
        created: parseAsString.withDefault(""),
        delivery: parseAsString.withDefault(""),
        country: parseAsString.withDefault(""),
    },
};

/**
 * `delivery_slot_date` is a calendar `date` column on the API, so the picker's end-of-day
 * timestamps (`…T23:59:59.999Z`) are trimmed back to plain `YYYY-MM-DD` days.
 */
function toDayColumnFilter(filter: TableViewFilter): TableViewFilter {
    const day = (value: unknown) => (typeof value === "string" ? value.slice(0, 10) : value);
    return { ...filter, value: Array.isArray(filter.value) ? filter.value.map(day) : day(filter.value) } as TableViewFilter;
}

/** Stable row id accessor, so DataTable doesn't receive a new `getRowId` every render. */
const getOrderRowId = (row: AdminOrder) => String(row.id);

/**
 * The Orders workbench. Stitches together the status tabs, the toolbar, the DataTable, the bulk
 * action bar, and the quick preview drawer. Pagination/sort/search/facets all flow through
 * {@link useTableView} so the URL is the source of truth — refreshes and deep links restore the
 * same view. Status lives in the TableView `filter[]` (as `status:eq:X`) so the wire grammar
 * matches the URL exactly; the visible UI is the tab strip.
 */
export function OrdersList() {
    const t = useTranslations("Orders.list");
    const statusT = useTranslations("OrderStatus");
    const paymentT = useTranslations("PaymentStatus");
    const locale = useLocale() as Locale;
    const router = useRouter();
    const queryClient = useQueryClient();

    const { facets } = useOrderFilters();
    const dateFacets = useMemo<DateFacetDef[]>(
        () => [
            { paramKey: "created", label: t("filters.created"), calendar: "auto" },
            { paramKey: "delivery", label: t("filters.delivery"), calendar: "auto" },
        ],
        [t],
    );

    const tv = useTableView(TABLE_VIEW_OPTIONS);

    /** Below xl the default set overflows and the pinned actions column covers the customer email; payment and date step aside. */
    const narrow = useMediaQuery(NARROW_QUERY);
    const ui = useColumnState({
        id: TABLE_ID,
        defaultColumnVisibility: {
            shipTo: false,
            delivery: false,
            items: false,
            coupon: false,
            source: false,
            ...(narrow ? { payment: false, date: false } : {}),
        },
        defaultPinning: ORDERS_DEFAULT_PINNING,
    });

    const selection = useSelectionState();

    /** Derive the tab strip value from the canonical TableView filter[]. `trashed` lives as an
     *  extras-backed flag (not a filter entry) because the server treats it as a scope flip
     *  rather than a per-column predicate. */
    const status: StatusTabKey = useMemo(() => {
        if (tv.trashed) return "trashed";
        const entry = tv.query.filter.find((f) => f.field === "status" && f.op === "eq");
        const value = entry?.value;
        if (typeof value === "string" && STATUS_TAB_VALUES.includes(value)) return value as StatusTabKey;
        return "any";
    }, [tv.query.filter, tv.trashed]);

    const columnFacetValues = useFacetValuesFromQuery(tv.query, FACET_COLUMN_MAP);
    const setColumnFacet = useSetFacetValue(tv.query, tv.setFilter, FACET_COLUMN_MAP);

    /** `source` + `payment` ride `filter[]`; `country` is the controller-side billing-country
     *  `whereExists` extra, projected here onto the same `Record<string, string[]>` shape the
     *  toolbar wants and stored as a comma-joined extra in the URL. */
    const facetValues = useMemo<Record<string, string[]>>(
        () => ({ ...columnFacetValues, country: tv.country.length > 0 ? tv.country.split(",") : [] }),
        [columnFacetValues, tv.country],
    );
    const setFacetValues = useCallback(
        (key: string, values: string[]) => {
            if (key === "country") {
                tv.setCountry(values.join(","));
                return;
            }
            setColumnFacet(key, values);
        },
        [setColumnFacet, tv],
    );

    const dateFacetValuesRaw = useMemo(() => ({ created: tv.created, delivery: tv.delivery }), [tv.created, tv.delivery]);
    const dateFacetValues = useDateFacetValues(
        dateFacetValuesRaw,
        useMemo(
            () => ({
                created: { field: "created_at", calendar: "auto" as const },
                delivery: { field: "delivery_slot_date", calendar: "auto" as const },
            }),
            [],
        ),
    );

    const setDateFacet = useCallback(
        (key: string, value: typeof dateFacetValues.created) => {
            /** The chip's display string (`created` / `delivery` extra) and the wire predicate
             *  (`created_at` / `delivery_slot_date` filter[]) must move together — one `patch`, never
             *  two chained writes (they race on router.replace and the filter[] gets clobbered, so
             *  the date never applies). */
            const isDelivery = key === "delivery";
            const field = isDelivery ? "delivery_slot_date" : "created_at";
            const remaining = tv.query.filter.filter((f) => f.field !== field);
            const raw = value !== null ? dateFilterValueToTableViewFilter(field, value) : null;
            const mapped = raw !== null && isDelivery ? toDayColumnFilter(raw) : raw;
            tv.patch({
                query: { filter: mapped !== null ? [...remaining, mapped] : remaining },
                extras: isDelivery
                    ? { delivery: serializeDateFacetForUrl(value) ?? "" }
                    : { created: serializeDateFacetForUrl(value) ?? "" },
            });
        },
        [tv],
    );

    /** Sort projection — single-sort UI ↔ TableViewSort[] array. */
    const sort = useMemo(() => tableViewToSingleSort(tv.query.sort), [tv.query.sort]);
    const setSort = useCallback((next: typeof sort) => tv.setSort(singleSortToTableView(next)), [tv.setSort]);

    const { data: counts } = useOrderCounts();

    /**
     * Read `?customer_id=` from the current URL so a `View this customer's orders` link from the
     * customers detail page lands here pre-filtered. The current implementation pushes a
     * `customer_id:eq:N` entry through `tv.setFilter` once on mount — the page builds its own
     * cross-link rather than declaring `customer_id` as a top-level extra.
     */
    const searchParams = useSearchParams();
    const customerIdParam = searchParams?.get("customer_id");
    const customerIdFilter = customerIdParam !== null && customerIdParam.length > 0 ? Number(customerIdParam) : undefined;
    useEffect(() => {
        if (customerIdFilter === undefined || !Number.isFinite(customerIdFilter)) return;
        const existing = tv.query.filter.find((f) => f.field === "customer_id");
        if (existing !== undefined && existing.value === customerIdFilter) return;
        const others = tv.query.filter.filter((f) => f.field !== "customer_id");
        tv.setFilter([...others, { field: "customer_id", op: "eq", value: customerIdFilter }]);
    }, [customerIdFilter, tv.query.filter, tv.setFilter]);

    const { data, isPending, isPlaceholderData, isError, refetch } = useOrdersList({
        query: tv.query,
        q: tv.q.length > 0 ? tv.q : undefined,
        trashed: tv.trashed ? true : undefined,
        country: tv.country.length > 0 ? tv.country : undefined,
    });

    const exportOrders = useExportOrders();
    const trackedExport = useTrackedOrderExport(locale);
    const runExport = async () => {
        const toastId = toast.add({ title: t("exportRunning"), timeout: 0, data: { tone: "loading" } });
        try {
            const result = await exportOrders.mutateAsync({
                query: tv.query,
                q: tv.q.length > 0 ? tv.q : undefined,
                trashed: tv.trashed ? true : undefined,
                country: tv.country.length > 0 ? tv.country : undefined,
            });
            if (result.mode === "queued") {
                trackedExport.track(result.export);
                toast.update(toastId, {
                    title: t("exportQueuedTitle", { total: formatNumber(result.total, locale) }),
                    description: t("exportNotifyHint"),
                    timeout: 6000,
                    data: { tone: "info" },
                });
                return;
            }
            toast.update(toastId, {
                title: t("exportDone", { count: result.total }),
                timeout: 3500,
                data: { tone: "success" },
            });
        } catch {
            toast.update(toastId, { title: t("exportFailed"), timeout: 4000, data: { tone: "error" } });
        }
    };

    const rows = data?.data ?? [];
    const meta = data?.meta ?? { page: tv.query.page, limit: tv.query.limit, total: 0, lastPage: 1 };

    /**
     * Quick preview — a stacked `?sheets=orders.preview~<id>` layer hosted by the layout, so it survives
     * refresh, deep links and Back. The list publishes its rows so the preview can show the row as an
     * instant placeholder and step to neighbouring rows.
     */
    usePublishOrderPreviewRows(data?.data ?? NO_ROWS);
    const { openRoot: openPreviewRoot, prefetch: prefetchPreview } = orderPreviewSheet.useSheet();
    /** Warm the preview chunk once rows are on screen, so the first open doesn't pay a lazy import
     *  plus its parse while the sheet animates in. */
    const hasRows = (data?.data.length ?? 0) > 0;
    useEffect(() => (hasRows ? scheduleIdle(prefetchPreview) : undefined), [hasRows, prefetchPreview]);
    const openPreview = useCallback((order: AdminOrder) => openPreviewRoot(String(order.id)), [openPreviewRoot]);

    const onOpenDetail = useCallback((order: AdminOrder) => router.push(`/orders/${order.id}` as never), [router]);

    /** The trash confirmation lives at list level so it outlives the row it was opened from. */
    const [trashing, setTrashing] = useState<AdminOrder | null>(null);
    const onRequestTrash = useCallback((order: AdminOrder) => setTrashing(order), []);

    /** Track which row's "mark completed" quick action is in flight so the icon stays disabled while pending. */
    const { mutateAsync: markCompletedAsync } = useMarkShipped();
    const [markingId, setMarkingId] = useState<number | null>(null);
    const onMarkCompleted = useCallback(
        async (order: AdminOrder) => {
            setMarkingId(order.id);
            try {
                await markCompletedAsync({ id: order.id });
                toast.add({ title: t("markedShipped"), timeout: 2500, data: { tone: "success" } });
            } catch {
                toast.add({ title: t("markShippedFailed"), timeout: 4000, data: { tone: "error" } });
            } finally {
                setMarkingId(null);
            }
        },
        [markCompletedAsync, t],
    );

    const onHideColumn = useCallback(
        (id: string) => ui.setColumnVisibility({ ...ui.columnVisibility, [id]: false }),
        [ui.setColumnVisibility, ui.columnVisibility],
    );

    const columns: ColumnDef<AdminOrder>[] = useMemo(
        () =>
            buildOrderColumns({
                locale,
                sort,
                onSort: setSort,
                onHideColumn,
                onOpenPreview: openPreview,
                onOpenDetail,
                onMarkCompleted,
                onRequestTrash,
                isMarkingCompleted: (id) => markingId === id,
                t,
                statusT,
                paymentT,
                sortLabels: { asc: t("sortAsc"), desc: t("sortDesc"), hide: t("hideColumn") },
            }),
        [
            locale,
            sort,
            setSort,
            onHideColumn,
            openPreview,
            onOpenDetail,
            onMarkCompleted,
            onRequestTrash,
            markingId,
            t,
            statusT,
            paymentT,
        ],
    );

    const columnVisibilityItems = useMemo(
        () =>
            columns
                .filter(
                    (col): col is typeof col & { id: string } =>
                        typeof col.id === "string" && col.id !== "select" && col.id !== "actions",
                )
                .map((col) => ({
                    id: col.id,
                    label: t(`columns.${col.id}` as never),
                    canHide: col.enableHiding !== false,
                })),
        [columns, t],
    );

    const onTabChange = useCallback(
        (value: StatusTabKey) => {
            /** `status` lives in `filter[]` but `trashed` is an extra — write both in one `patch`
             *  so the two don't race through separate `router.replace` calls. */
            const others = tv.query.filter.filter((f) => f.field !== "status");
            if (value === "any") {
                tv.patch({ query: { filter: others }, extras: { trashed: false } });
                return;
            }
            if (value === "trashed") {
                tv.patch({ query: { filter: others }, extras: { trashed: true } });
                return;
            }
            tv.patch({ query: { filter: [...others, { field: "status", op: "eq", value }] }, extras: { trashed: false } });
        },
        [tv],
    );

    const hasActiveFilters = useMemo(
        () => tv.q.length > 0 || tv.query.filter.length > 0 || tv.trashed || tv.created.length > 0 || tv.country.length > 0,
        [tv.q, tv.query.filter, tv.trashed, tv.created, tv.country],
    );

    const filterPanelLabels = useFilterPanelLabels();

    const clearAllFilters = useCallback(() => {
        tv.resetFilters({ q: "", trashed: false, created: "", country: "" });
    }, [tv]);

    /** Keyboard shortcuts living at the page level — DataTable owns j/k/x/e/Enter on focused rows. */
    const [helpOpen, setHelpOpen] = useState(false);
    useEffect(() => {
        const handler = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement | null;
            if (target?.matches('input, textarea, [contenteditable="true"]')) return;
            if (event.key === "/") {
                event.preventDefault();
                document.querySelector<HTMLInputElement>(`[data-table-search="${TABLE_ID}"], [type="search"]`)?.focus();
            } else if (event.key === "n") {
                event.preventDefault();
                router.push("/orders/new" as never);
            } else if (event.key === "?") {
                event.preventDefault();
                setHelpOpen(true);
            }
        };
        window.addEventListener("keydown", handler);
        return () => window.removeEventListener("keydown", handler);
    }, [router]);

    const renderCard = useCallback(
        (row: Row<AdminOrder>) => <OrderCard order={row.original} locale={locale} onOpenPreview={openPreview} />,
        [locale, openPreview],
    );

    const headerSubtitle = data === undefined ? t("loadingTotal") : t("totalOrders", { count: formatNumber(meta.total, locale) });

    return (
        <FillPage className="gap-3">
            <PageHeader
                title={t("title")}
                subtitle={headerSubtitle}
                overflow={
                    <DropdownMenu>
                        <DropdownMenuTrigger
                            render={(props) => (
                                <IconButton {...props} size="sm" aria-label={t("secondaryActions")}>
                                    <MoreHorizontal aria-hidden="true" />
                                </IconButton>
                            )}
                        />
                        <DropdownMenuContent align="end">
                            <DropdownMenuItem
                                onClick={() => {
                                    void queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
                                    refetch();
                                }}
                            >
                                {t("refresh")}
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => void runExport()} disabled={exportOrders.isPending}>
                                {t("export")}
                            </DropdownMenuItem>
                            {/** The shortcuts sheet lives here, labelled, instead of an unexplained keyboard icon in the header. */}
                            <DropdownMenuItem className="max-md:hidden" onClick={() => setHelpOpen(true)}>
                                <Keyboard aria-hidden="true" />
                                {t("keyboardShortcuts")}
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                }
                actions={
                    trackedExport.row === null ? undefined : (
                        <OrderExportPill
                            row={trackedExport.row}
                            canDownload={trackedExport.canDownload}
                            locale={locale}
                            onDownload={trackedExport.download}
                            onDismiss={trackedExport.dismiss}
                        />
                    )
                }
                primaryAction={
                    <Button variant="primary" size="sm" onClick={() => router.push("/orders/new" as never)}>
                        <Plus aria-hidden="true" />
                        {t("newOrder")}
                    </Button>
                }
            />

            <StatusTabs value={status} onChange={onTabChange} counts={counts} locale={locale} />

            <DataTable<AdminOrder>
                caption={t("title")}
                data={rows}
                columns={columns}
                getRowId={getOrderRowId}
                meta={meta}
                limitOptions={[10, 20, 50, 100]}
                onPageChange={tv.setPage}
                onLimitChange={tv.setLimit}
                sort={sort}
                onSortChange={setSort}
                selectedIds={selection.selectedIds}
                onSelectedIdsChange={selection.setSelected}
                columnVisibility={ui.columnVisibility}
                onColumnVisibilityChange={ui.setColumnVisibility}
                columnOrder={ui.columnOrder}
                onColumnOrderChange={ui.setColumnOrder}
                stickyColumns={ui.columnPinning}
                onColumnPinningChange={ui.setColumnPinning}
                columnSizing={ui.columnSizing}
                onColumnSizingChange={ui.setColumnSizing}
                density={ui.density}
                isLoading={isPending}
                isRefetching={isPlaceholderData}
                viewKey={`${tv.q}|${tv.trashed}|${tv.country}|${JSON.stringify(tv.query)}`}
                isError={isError}
                onRetry={() => refetch()}
                hasActiveFilters={hasActiveFilters}
                onClearFilters={clearAllFilters}
                activeFilterChips={[
                    ...(status === "any"
                        ? []
                        : [{ key: "status", label: statusTabLabel(status, t, statusT), onRemove: () => onTabChange("any") }]),
                    ...buildFilterChips({
                        q: tv.q,
                        onQChange: tv.setQ,
                        facets,
                        facetValues,
                        onFacetValuesChange: setFacetValues,
                    }),
                ]}
                emptyIllustration="orders"
                emptyAction={{ label: t("emptyCta"), href: "/orders/new" }}
                onRowOpen={onOpenDetail}
                renderCard={renderCard}
                toolbar={
                    <div className="flex flex-col gap-2">
                        <DataTableToolbar
                            searchPlaceholder={t("searchPlaceholder")}
                            q={tv.q}
                            onQChange={tv.setQ}
                            facets={facets}
                            facetValues={facetValues}
                            onFacetValuesChange={setFacetValues}
                            dateFacets={dateFacets}
                            dateFacetValues={dateFacetValues}
                            onDateFacetChange={setDateFacet}
                            locale={locale}
                            hasActiveFilters={hasActiveFilters}
                            onClearAll={clearAllFilters}
                            filterPanel={filterPanelLabels}
                            onRefresh={() => {
                                void queryClient.invalidateQueries({ queryKey: ["admin", "orders", "list"] });
                            }}
                            labels={{
                                clearAll: t("clearAll"),
                                refresh: t("refresh"),
                                selectedCount: (n) => formatNumber(n, locale),
                                clearFilter: t("clearFilter"),
                            }}
                            rightSlot={
                                <DataTableViewOptions
                                    columns={columnVisibilityItems}
                                    visibility={ui.columnVisibility}
                                    onVisibilityChange={ui.setColumnVisibility}
                                    density={ui.density}
                                    onDensityChange={ui.setDensity}
                                    columnOrder={ui.columnOrder}
                                    onColumnOrderChange={ui.setColumnOrder}
                                    pinnedIds={ui.pinnedIds}
                                    onReset={ui.reset}
                                    labels={{
                                        trigger: t("viewOptions"),
                                        columnsHeading: t("columnsHeading"),
                                        densityHeading: t("densityHeading"),
                                        density: {
                                            comfortable: t("density.comfortable"),
                                            cozy: t("density.cozy"),
                                            compact: t("density.compact"),
                                        },
                                    }}
                                />
                            }
                        />
                    </div>
                }
                labels={{
                    empty: { title: t("empty"), description: t("emptyDescription") },
                    filtered: { title: t("filteredEmpty"), description: t("filteredEmptyDescription") },
                    clearFiltersLabel: t("clearAll"),
                    errorTitle: t("loadError"),
                    errorRetry: t("retry"),
                    pagination: {
                        rowsPerPage: t("rowsPerPage"),
                        showing: (from, to, total) =>
                            t("showing", {
                                from: formatNumber(from, locale),
                                to: formatNumber(to, locale),
                                total: formatNumber(total, locale),
                            }),
                        selectedOf: (selected, total) =>
                            t("selectedOf", { selected: formatNumber(selected, locale), total: formatNumber(total, locale) }),
                        first: t("first"),
                        previous: t("previous"),
                        next: t("next"),
                        last: t("last"),
                        pageOf: (page, lastPage) =>
                            t("pageOf", { page: formatNumber(page, locale), lastPage: formatNumber(lastPage, locale) }),
                    },
                }}
                formatNumber={(value) => formatNumber(value, locale)}
                skeletonColumnWidths={[1, 2, 2, 2, 3, 2, 2, 2, 1, 1, 2, 2]}
                bulkActions={(bulk) => <BulkActions selectedIds={bulk.selectedIds} onClear={bulk.clearSelection} />}
            />

            <KeyboardHelpDialog open={helpOpen} onOpenChange={setHelpOpen} />
            <OverlayTarget target={trashing}>
                {(order, { open }) => (
                    <TrashOrderDialog
                        open={open}
                        order={order}
                        onOpenChange={(next) => {
                            if (!next) setTrashing(null);
                        }}
                    />
                )}
            </OverlayTarget>
        </FillPage>
    );
}

interface OrderCardProps {
    order: AdminOrder;
    locale: Locale;
    onOpenPreview: (order: AdminOrder) => void;
}

/**
 * Mobile card renderer. The desktop columns collapse to a stack with status pill + total + total
 * + relative date. The wrapper is a `<div role="button">` rather than a `<button>` because the
 * RiskFlagsRow inside renders its own `<button>` chips for hover-card triggers — nesting buttons
 * would emit a hydration error. Memoised: DataTable re-invokes the card renderer on every commit
 * (resize, selection), and an unchanged order shouldn't re-run its formatters.
 */
const OrderCard = memo(function OrderCard({ order, locale, onOpenPreview }: OrderCardProps) {
    return (
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a real <button> would nest the RiskFlagChip buttons inside, breaking hydration
        <div
            role="button"
            tabIndex={0}
            onClick={() => onOpenPreview(order)}
            onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onOpenPreview(order);
                }
            }}
            className="flex w-full cursor-pointer flex-col items-start gap-2 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
            <div className="flex w-full items-center justify-between">
                <span className="font-semibold text-ui tabular-nums">#{formatOrderNumber(order.orderNumber, locale)}</span>
                <span className="font-medium text-ui tabular-nums">{formatMoney(order.grandTotal, locale)}</span>
            </div>
            <div className="flex w-full min-w-0 items-center justify-between gap-2 text-meta">
                <CustomerDisplayName
                    identity={orderCustomerIdentity(order)}
                    className="min-w-0 truncate text-muted-foreground [text-align:match-parent]"
                />
                <OrderStatusBadge status={order.status} />
            </div>
            <div className="flex w-full items-center justify-between text-muted-foreground text-meta">
                <span>{formatRelativeTime(order.createdAt, locale)}</span>
                <RiskFlagsRow flags={order.riskFlags} />
            </div>
            <DeliverySlotChip slot={order.deliverySlot} />
        </div>
    );
});

/** Re-export so the OrderCard component is testable in isolation if needed. */
export { OrderCard };
/** Re-exported helper for storybook-ish tests that need a formatted date label. */
export const __testHelpers = { formatDateTime };
