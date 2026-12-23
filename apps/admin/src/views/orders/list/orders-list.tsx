"use client";

import { FillPage, OverlayTarget } from "@raayti/panel-kit";
import { useTabTitle } from "@raayti/panel-kit/tab";
import type { Locale } from "@raayti/shared/i18n";
import { useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { parseAsBoolean, parseAsString } from "nuqs";
import { memo, useCallback, useEffect, useMemo, useState } from "react";

import { CustomerDisplayName } from "#/components/CustomerDisplayName";
import { ListScopeBar, ScopeMedia } from "#/components/list-scope/list-scope-bar";
import { useCouponScopeRecord, useCustomerScopeRecord } from "#/components/list-scope/scope-records";
import { OrderStatusBadge } from "#/components/OrderStatusBadge";
import { PageHeader } from "#/components/PageHeader";
import { SampleLabel } from "#/components/samples/sample-label";
import { SampleNotice } from "#/components/samples/sample-notice";
import { SubtitleLoading } from "#/components/subtitle-loading";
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
import { BadgePercent, Keyboard, MoreHorizontal, Plus, User } from "#/icons";
import { orderCustomerIdentity } from "#/lib/customer-display";
import { formatDateTime, formatMoney, formatNumber, formatRelativeTime, formatOrderNumber } from "#/lib/format";
import { Link, useRouter } from "#/lib/i18n/navigation";
import { useExportOrders, useMarkShipped, useOrderCounts, useOrdersList } from "#/lib/queries/orders";
import { routes } from "#/lib/routes";
import { useCan } from "#/lib/shop/shop-context";
import {
    dateFilterValueToTableViewFilter,
    type FacetColumnMap,
    scopeIdFrom,
    serializeDateFacetForUrl,
    type TableViewFilter,
    useListSort,
    useDateFacetValues,
    useFacetValuesFromQuery,
    useSetFacetValue,
    useTableView,
    withoutScope,
} from "#/lib/table-view";
import type { AdminOrder } from "#/lib/types";
import { useMediaQuery } from "#/lib/use-media-query";
import { OrderExportPill } from "#/views/orders/list/order-export-pill";
import { useTrackedOrderExport } from "#/views/orders/list/use-tracked-order-export";
import { DeliverySlotChip } from "#/views/orders/shared/delivery-slot";

import { orderPdfSheet } from "../pdf/sheet-definition";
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

/** The record scopes an orders list can be narrowed to; neither is ever a toolbar chip. */
const SCOPE_FIELDS = new Set(["customer_id", "coupon_id"]);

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
    const canInvoice = useCan("sales_invoices.manage");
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

    /** The header's sort: the URL's, else the list's default (`default-sorts.json`, the API's own). */
    const { sort, setSort } = useListSort(tv.query.sort, tv.setSort, "admin/orders");

    /** The tab counts follow the list's filters (the API ignores the status entry), so a scoped list counts its own orders. */
    const { data: counts } = useOrderCounts(tv.query.filter);

    /**
     * One customer's orders (customer page, order page, customers list) or one coupon's orders (the
     * coupon page): a `customer_id` / `coupon_id` filter naming one record is a scope, shown by the
     * scope bar above the tabs and left with its «نمایش همه».
     */
    const customerScopeId = scopeIdFrom(tv.query.filter, "customer_id");
    const couponScopeId = scopeIdFrom(tv.query.filter, "coupon_id");
    const customerScope = useCustomerScopeRecord(customerScopeId);
    const couponScope = useCouponScopeRecord(couponScopeId);
    const clearScope = useCallback((field: string) => tv.setFilter(withoutScope(tv.query.filter, field)), [tv]);
    const scoped = customerScopeId !== null || couponScopeId !== null;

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
    const { open: openPreviewRoot, prefetch: prefetchPreview } = orderPreviewSheet.useSheet();
    /** Warm the preview chunk once rows are on screen, so the first open doesn't pay a lazy import
     *  plus its parse while the sheet animates in. */
    const hasRows = (data?.data.length ?? 0) > 0;
    useEffect(() => (hasRows ? scheduleIdle(prefetchPreview) : undefined), [hasRows, prefetchPreview]);
    const openPreview = useCallback((order: AdminOrder) => openPreviewRoot({ id: order.id }), [openPreviewRoot]);

    const onOpenDetail = useCallback(
        (order: AdminOrder) => router.push(routes.orders.detail.generate({ id: order.id }) as never),
        [router],
    );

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

    /** A record scope is not a filter: a customer with no orders is an empty list, not "nothing matched". */
    const hasActiveFilters = useMemo(
        () =>
            tv.q.length > 0 ||
            tv.query.filter.some((f) => !SCOPE_FIELDS.has(f.field)) ||
            tv.trashed ||
            tv.created.length > 0 ||
            tv.country.length > 0,
        [tv.q, tv.query.filter, tv.trashed, tv.created, tv.country],
    );

    const filterPanelLabels = useFilterPanelLabels();

    /** Clears every filter and the tab in one write, keeping the record scope (the scope bar owns leaving it). */
    const clearAllFilters = useCallback(() => {
        tv.patch({
            query: { filter: tv.query.filter.filter((f) => SCOPE_FIELDS.has(f.field)), filterOr: [] },
            extras: { q: "", trashed: false, created: "", country: "", delivery: "" },
        });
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
                router.push(routes.orders.create.generate() as never);
            } else if (event.key === "?") {
                event.preventDefault();
                setHelpOpen(true);
            }
        };
        window.addEventListener("keydown", handler);
        return () => window.removeEventListener("keydown", handler);
    }, [router]);

    const renderCard = useCallback((row: Row<AdminOrder>) => <OrderCard order={row.original} locale={locale} />, [locale]);

    const headerSubtitle =
        data === undefined ? (
            <SubtitleLoading label={t("loadingTotal")} sample={t("totalOrders", { count: formatNumber(100, locale) })} />
        ) : (
            t("totalOrders", { count: formatNumber(meta.total, locale) })
        );

    const filterChips = useMemo(
        () => buildFilterChips({ q: tv.q, onQChange: tv.setQ, facets, facetValues, onFacetValuesChange: setFacetValues }),
        [tv.q, tv.setQ, facets, facetValues, setFacetValues],
    );
    const scopeSummary = counts?.all === undefined ? undefined : t("totalOrders", { count: formatNumber(counts.all, locale) });
    const customerHref = customerScopeId === null ? undefined : routes.customers.detail.generate({ id: customerScopeId });
    const couponHref = couponScopeId === null ? undefined : routes.coupons.detail.generate({ id: couponScopeId });
    const scopeTitle = ((): string => {
        if (customerScopeId !== null) return t("scope.customer.title");
        if (couponScopeId !== null) return t("scope.coupon.title");
        return t("title");
    })();
    useTabTitle(scoped ? scopeTitle : null);
    const scopeBack = ((): { href: string; label: string } | undefined => {
        if (customerHref !== undefined) return { href: customerHref, label: t("scope.customer.back") };
        if (couponHref !== undefined) return { href: couponHref, label: t("scope.coupon.back") };
        return undefined;
    })();
    /** A scoped list with nothing in it at all: name the record and offer the next step. */
    const scopedEmpty = scoped && !hasActiveFilters;
    const emptyCopy = ((): { title: string; description: string } => {
        if (scopedEmpty && customerScopeId !== null) {
            return { title: t("scope.customer.emptyTitle"), description: t("scope.customer.emptyDescription") };
        }
        if (scopedEmpty) return { title: t("scope.coupon.emptyTitle"), description: t("scope.coupon.emptyDescription") };
        return { title: t("empty"), description: t("emptyDescription") };
    })();
    const emptyAction = ((): { label: string; href?: string; onClick?: () => void } => {
        if (scopedEmpty && customerScopeId !== null) {
            return {
                label: t("scope.customer.newOrder"),
                href: routes.orders.create.generate(undefined, { customer: customerScopeId }),
            };
        }
        if (scopedEmpty) return { label: t("scope.showAll"), onClick: () => clearScope("coupon_id") };
        return { label: t("emptyCta"), href: routes.orders.create.generate() };
    })();

    return (
        <FillPage className="gap-3">
            <PageHeader
                title={scopeTitle}
                subtitle={
                    canInvoice && !scoped ? (
                        <span className="inline-flex flex-wrap gap-x-1.5">
                            {headerSubtitle}
                            <span aria-hidden="true">·</span>
                            <span>
                                {t.rich("invoiceHint", {
                                    link: (chunks) => (
                                        <Link
                                            href={routes.salesInvoices.create.generate() as never}
                                            className="text-link underline-offset-4 hover:underline"
                                        >
                                            {chunks}
                                        </Link>
                                    ),
                                })}
                            </span>
                        </span>
                    ) : (
                        headerSubtitle
                    )
                }
                back={scopeBack}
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
                    <Button variant="primary" size="sm" onClick={() => router.push(routes.orders.create.generate() as never)}>
                        <Plus aria-hidden="true" />
                        {t("newOrder")}
                    </Button>
                }
            />

            {customerScopeId === null ? null : (
                <ListScopeBar
                    label={t("scope.customer.kind")}
                    name={customerScope?.name}
                    href={customerHref}
                    hrefLabel={customerScope === undefined ? undefined : t("scope.customer.open", { name: customerScope.name })}
                    media={<ScopeMedia icon={<User />} />}
                    summary={scopeSummary}
                    clearLabel={t("scope.showAll")}
                    onClear={() => clearScope("customer_id")}
                />
            )}
            {couponScopeId === null ? null : (
                <ListScopeBar
                    label={t("scope.coupon.kind")}
                    name={couponScope === undefined ? undefined : <bdi dir="ltr">{couponScope.name}</bdi>}
                    href={couponHref}
                    hrefLabel={couponScope === undefined ? undefined : t("scope.coupon.open", { name: couponScope.name })}
                    media={<ScopeMedia icon={<BadgePercent />} />}
                    summary={scopeSummary}
                    clearLabel={t("scope.showAll")}
                    onClear={() => clearScope("coupon_id")}
                />
            )}

            <SampleNotice kind="orders" rows={rows} />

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
                    ...filterChips,
                ]}
                emptyIllustration="orders"
                emptyAction={emptyAction}
                onRowOpen={onOpenDetail}
                renderCard={renderCard}
                onCardOpen={openPreview}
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
                            chips={filterChips}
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
                    empty: emptyCopy,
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
                bulkActions={(bulk) => (
                    <BulkActions
                        selectedIds={bulk.selectedIds}
                        onClear={bulk.clearSelection}
                        withSamples={rows.some((row) => row.isSample === true && bulk.selectedIds.has(String(row.id)))}
                    />
                )}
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
            <orderPdfSheet.Host />
        </FillPage>
    );
}

interface OrderCardProps {
    order: AdminOrder;
    locale: Locale;
}

/**
 * Mobile card renderer. The desktop columns collapse to a stack with status pill + total + total
 * + relative date. The grid makes the whole card open the preview; the risk chips inside keep their
 * own hover cards. Memoised: DataTable re-invokes the card renderer on every commit (resize,
 * selection), and an unchanged order shouldn't re-run its formatters.
 */
const OrderCard = memo(function OrderCard({ order, locale }: OrderCardProps) {
    return (
        <article className="flex w-full flex-col items-start gap-2 text-start">
            <div className="flex w-full items-center justify-between">
                <span className="inline-flex items-center gap-2">
                    <span className="font-semibold text-ui tabular-nums">#{formatOrderNumber(order.orderNumber, locale)}</span>
                    <SampleLabel show={order.isSample} />
                </span>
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
        </article>
    );
});

/** Re-export so the OrderCard component is testable in isolation if needed. */
export { OrderCard };
/** Re-exported helper for storybook-ish tests that need a formatted date label. */
export const __testHelpers = { formatDateTime };
