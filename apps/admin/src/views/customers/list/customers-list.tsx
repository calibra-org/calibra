"use client";

import { FillPage, OverlayTarget } from "@raayti/panel-kit";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { parseAsString, parseAsStringEnum } from "nuqs";
import { useCallback, useMemo, useState } from "react";

import { PageHeader } from "#/components/PageHeader";
import { SampleNotice } from "#/components/samples/sample-notice";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button } from "#/components/ui/button";
import {
    DataTable,
    DataTableToolbar,
    DataTableViewOptions,
    type DateFacetDef,
    type FacetedFilterDef,
    type Row,
    useColumnState,
    useFilterPanelLabels,
    useSelectionState,
} from "#/components/ui/data-grid";
import { calendarForLocale } from "#/components/ui/date-picker/date-lib";
import { Globe, Plus, Tag } from "#/icons";
import { formatCountry, formatNumber } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";
import { runWithToast } from "#/lib/mutation-toast";
import { proxyErrorStatus } from "#/lib/queries/api-client";
import {
    type CustomerTabKey,
    useBulkRowPasswordResetMutation,
    useBulkRowStatusMutation,
    useCustomerCounts,
    useCustomersList,
    useDeleteCustomer,
    useRestoreCustomer,
} from "#/lib/queries/customers";
import { routes } from "#/lib/routes";
import {
    boundsToDateFilterValue,
    dateFilterValueToTableViewFilter,
    type FacetColumnMap,
    useListSort,
    tableViewFilterToDateFilterValue,
    useFacetValuesFromQuery,
    useSetFacetValue,
    useTableView,
} from "#/lib/table-view";
import type { AdminCustomer } from "#/lib/types";
import { useMediaQuery } from "#/lib/use-media-query";

import { CustomerBulkActions } from "./bulk-actions";
import { buildCustomerColumns, CustomerCard } from "./columns";
import { newCustomerSheet } from "./new-customer-sheet-definition";
import { CustomerStatusTabs } from "./status-tabs";

const TABLE_ID = "admin.customers.list";
/** Narrower than xl, where the default column set slides under the pinned actions column. Server renders as wide. */
const NARROW_QUERY = "(max-width: 1279.98px)";

/** Selection rides the start edge and row actions the end edge, so the edge shadows show when columns overflow. */
const CUSTOMERS_DEFAULT_PINNING = { start: ["select"], end: ["actions"] };

const COUNTRY_FACET_CODES = ["IR", "US", "DE", "GB"] as const;

const SUSPENSION_FACET_OPTIONS = ["active", "suspended"] as const;

/** A row action waiting on the operator: moving to trash, or forcing a suspend past active orders. */
interface PendingRowConfirm {
    kind: "delete" | "forceSuspend";
    row: AdminCustomer;
}

const TAB_VALUES: CustomerTabKey[] = ["any", "account", "guest", "big", "new", "inactive", "no_address", "trashed"];

/**
 * Facet → TableView column mapping. The toolbar's `country` facet projects onto
 * `filter[]=country_default:in:...` on the wire; `status` projects onto `filter[]=status:in:...`.
 * Values get uppercased for the country code so the wire stays canonical.
 */
const FACET_COLUMN_MAP: FacetColumnMap = {
    country: { field: "country_default", op: "in", transform: (v) => v.toUpperCase() },
    status: { field: "status", op: "in" },
};

/**
 * {@link useTableView} options, hoisted so their identity is stable: the hook memoises `query` and
 * every setter on `extras`, so an inline literal rebuilt them (and with them the columns) on every
 * render.
 */
const TABLE_VIEW_OPTIONS = {
    extras: {
        q: parseAsString.withDefault(""),
        tab: parseAsStringEnum<CustomerTabKey>(TAB_VALUES).withDefault("any"),
        last_order_after: parseAsString.withDefault(""),
        last_order_before: parseAsString.withDefault(""),
    },
};

/** Stable row id accessor, so DataTable doesn't receive a new `getRowId` every render. */
const getCustomerRowId = (row: AdminCustomer) => String(row.id);

export function CustomersListClient() {
    const locale = useLocale() as Locale;
    const t = useTranslations("Customers");
    const router = useRouter();
    const statusT = useTranslations("Customers.statusBadge");
    const samplesT = useTranslations("Samples");
    const { open: openNewCustomer, prefetch: prefetchNewCustomer } = newCustomerSheet.useSheet();

    /**
     * One URL-state hook for everything that lives on the wire: pagination, sort, filter[],
     * filterOr[], plus the customers-specific extras (`q`, `tab`, and the aggregate
     * `last_order_after` / `last_order_before` bounds the controller's whereExists subquery
     * applies). The date chips have NO human URL key of their own — `created` reads back from the
     * `created_at` filter[], `lastOrder` from the `last_order_*` bounds — so the URL carries only
     * wire-shaped state.
     */
    const tv = useTableView(TABLE_VIEW_OPTIONS);

    const calendar = calendarForLocale(locale === "fa" ? "fa" : "en");

    /** Below xl the default set overflows and the pinned actions column covers the total spent; phone and last order step aside. */
    const narrow = useMediaQuery(NARROW_QUERY);
    const ui = useColumnState({
        id: TABLE_ID,
        defaultColumnVisibility: {
            ...(narrow ? { lastOrder: false } : {}),
            /** The phone sits under the name in the customer cell. */
            phone: false,
            nationalId: false,
            country: false,
            channel: false,
            aov: false,
            tags: false,
        },
        defaultPinning: CUSTOMERS_DEFAULT_PINNING,
    });

    const selection = useSelectionState();

    const { data: counts } = useCustomerCounts();

    const facets = useMemo<FacetedFilterDef[]>(
        () => [
            {
                paramKey: "country",
                label: t("table.country"),
                multiple: true,
                icon: <Globe className="size-3.5" aria-hidden="true" />,
                options: COUNTRY_FACET_CODES.map((code) => ({ value: code, label: formatCountry(code, locale) ?? code })),
            },
            {
                paramKey: "status",
                label: t("table.status"),
                multiple: true,
                icon: <Tag className="size-3.5" aria-hidden="true" />,
                options: SUSPENSION_FACET_OPTIONS.map((s) => ({ value: s, label: statusT(s as never) })),
            },
        ],
        [t, statusT, locale],
    );

    const dateFacets = useMemo<DateFacetDef[]>(
        () => [
            { paramKey: "created", label: t("table.createdAt"), calendar: "auto" },
            { paramKey: "lastOrder", label: t("table.lastOrder"), calendar: "auto" },
        ],
        [t],
    );

    /** Facet values projected from the canonical TableView filter[]. Read-only — onChange goes
     *  back through `tv.setFilter` to keep the URL in lock-step with the wire shape. */
    const facetValues = useFacetValuesFromQuery(tv.query, FACET_COLUMN_MAP);
    const setFacetValues = useSetFacetValue(tv.query, tv.setFilter, FACET_COLUMN_MAP);

    /** Date chips have NO separate URL key — they read back from the wire so URL == request.
     *  `created` reconstructs from the `created_at` filter[] entry; `lastOrder` from the aggregate
     *  `last_order_after` / `last_order_before` bounds. Both recover as absolute day ranges (the
     *  relative period the operator originally picked isn't stored on the wire). */
    const dateFacetValues = useMemo(
        () => ({
            created: tableViewFilterToDateFilterValue(
                tv.query.filter.find((f) => f.field === "created_at"),
                calendar,
            ),
            lastOrder: boundsToDateFilterValue(tv.last_order_after, tv.last_order_before, calendar),
        }),
        [tv.query.filter, tv.last_order_after, tv.last_order_before, calendar],
    );

    const setDateFacet = useCallback(
        (key: string, value: typeof dateFacetValues.created) => {
            if (key === "created") {
                /** Persist the chip purely as a `created_at` filter[] entry — no human URL key. */
                const remaining = tv.query.filter.filter((f) => f.field !== "created_at");
                if (value !== null) {
                    const mapped = dateFilterValueToTableViewFilter("created_at", value);
                    tv.setFilter(mapped !== null ? [...remaining, mapped] : remaining);
                } else {
                    tv.setFilter(remaining);
                }
                return;
            }
            if (key === "lastOrder") {
                /** Aggregate bounds — the controller applies `orders.created_at >= after AND <= before`
                 *  via a whereExists subquery; can't be a TableView filter on customers. Both bounds
                 *  write in one `setExtras` so a range doesn't clobber itself. */
                if (value === null) {
                    tv.setExtras({ last_order_after: "", last_order_before: "" });
                    return;
                }
                const mapped = dateFilterValueToTableViewFilter("last_order_at", value);
                if (mapped === null) {
                    tv.setExtras({ last_order_after: "", last_order_before: "" });
                    return;
                }
                if (mapped.op === "between") {
                    const [start, end] = mapped.value as readonly [string, string];
                    tv.setExtras({ last_order_after: start, last_order_before: end });
                } else if (mapped.op === "gte") {
                    tv.setExtras({ last_order_after: mapped.value as string, last_order_before: "" });
                } else if (mapped.op === "lte") {
                    tv.setExtras({ last_order_after: "", last_order_before: mapped.value as string });
                }
            }
        },
        [tv],
    );

    /** The header's sort: the URL's, else the list's default (`default-sorts.json`, the API's own). */
    const { sort, setSort } = useListSort(tv.query.sort, tv.setSort, "admin/customers");

    const {
        data: result,
        isPending,
        isPlaceholderData,
        isError,
        refetch,
    } = useCustomersList({
        query: tv.query,
        q: tv.q.length > 0 ? tv.q : undefined,
        tab: tv.tab,
        include_stats: true,
        last_order_after: tv.last_order_after.length > 0 ? tv.last_order_after : undefined,
        last_order_before: tv.last_order_before.length > 0 ? tv.last_order_before : undefined,
    });

    const deleteMutation = useDeleteCustomer();
    const [pendingConfirm, setPendingConfirm] = useState<PendingRowConfirm | null>(null);
    const { mutateAsync: restoreCustomer } = useRestoreCustomer();
    const { mutateAsync: setCustomerStatus } = useBulkRowStatusMutation();
    const { mutateAsync: sendPasswordReset } = useBulkRowPasswordResetMutation();

    const columns = useMemo(
        () =>
            buildCustomerColumns({
                locale,
                sort,
                onSort: setSort,
                onHideColumn: (columnId) => ui.setColumnVisibility({ ...ui.columnVisibility, [columnId]: false }),
                sortLabels: {
                    asc: t("sort.asc"),
                    desc: t("sort.desc"),
                    hide: t("sort.hide"),
                },
                t: (key, values) => t(key, values),
                statusT: (key) => statusT(key as never),
                sampleLabel: samplesT("label"),
                onOpenPreview: (row) => router.push(routes.customers.detail.generate({ id: row.id }) as never),
                onSuspend: async (row) => {
                    try {
                        await runWithToast(
                            () => setCustomerStatus({ customerId: row.id, status: "suspended" }),
                            { success: t("feedback.suspended"), error: t("feedback.suspendFailed") },
                            { passthroughStatuses: [409] },
                        );
                    } catch (error) {
                        if (proxyErrorStatus(error) === 409) setPendingConfirm({ kind: "forceSuspend", row });
                    }
                },
                onUnsuspend: (row) =>
                    runWithToast(() => setCustomerStatus({ customerId: row.id, status: "active" }), {
                        success: t("feedback.activated"),
                        error: t("feedback.activateFailed"),
                    }),
                onSendReset: (row) =>
                    runWithToast(() => sendPasswordReset(row.id), {
                        success: t("feedback.resetSent"),
                        error: t("feedback.resetFailed"),
                    }),
                onSoftDelete: (row) => setPendingConfirm({ kind: "delete", row }),
                onRestore: (row) =>
                    runWithToast(() => restoreCustomer(row.id), {
                        success: t("feedback.restored"),
                        error: t("feedback.restoreFailed"),
                    }),
            }),
        [
            locale,
            t,
            statusT,
            samplesT,
            router,
            restoreCustomer,
            setCustomerStatus,
            sendPasswordReset,
            sort,
            setSort,
            ui.columnVisibility,
            ui.setColumnVisibility,
        ],
    );

    const guestLabel = t("guest");
    const renderCard = useCallback(
        (row: Row<AdminCustomer>) => (
            <CustomerCard
                customer={row.original}
                locale={locale}
                guestLabel={guestLabel}
                ordersLabel={(count) => t("card.orders", { count })}
            />
        ),
        [locale, guestLabel, t],
    );

    /** Rejects on failure (after the error toast) so the confirm dialog stays open for a retry. */
    const confirmPendingRow = (target: PendingRowConfirm) => {
        if (target.kind === "delete") {
            return runWithToast(
                () => deleteMutation.mutateAsync(target.row.id),
                { success: t("feedback.deleted"), error: t("feedback.deleteFailed") },
                { rethrow: true },
            );
        }
        return runWithToast(
            () => setCustomerStatus({ customerId: target.row.id, status: "suspended", force: true }),
            { success: t("feedback.suspended"), error: t("feedback.suspendFailed") },
            { rethrow: true },
        );
    };

    const meta = result?.meta ?? { page: tv.query.page, limit: tv.query.limit, total: 0, lastPage: 1 };

    const columnVisibilityItems = useMemo(
        () => [
            { id: "customer", label: t("table.customer"), canHide: false },
            { id: "nationalId", label: t("table.nationalId"), canHide: true },
            { id: "phone", label: t("table.phone"), canHide: true },
            { id: "country", label: t("table.country"), canHide: true },
            { id: "channel", label: t("table.channel"), canHide: true },
            { id: "ordersCount", label: t("table.orders"), canHide: true },
            { id: "totalSpent", label: t("table.spent"), canHide: true },
            { id: "aov", label: t("table.aov"), canHide: true },
            { id: "lastOrder", label: t("table.lastOrder"), canHide: true },
            { id: "createdAt", label: t("table.createdAt"), canHide: true },
            { id: "tags", label: t("table.tags"), canHide: true },
            { id: "status", label: t("table.status"), canHide: true },
        ],
        [t],
    );

    const hasActiveFilters =
        tv.q.length > 0 || tv.tab !== "any" || Object.values(facetValues).some((arr) => Array.isArray(arr) && arr.length > 0);

    const filterPanelLabels = useFilterPanelLabels();

    const clearAllFilters = useCallback(() => {
        tv.resetFilters({ q: "", tab: "any", last_order_after: "", last_order_before: "" });
    }, [tv]);

    /** No-op toggle map; this page has no boolean toggles but the toolbar still wants the shape. */
    const emptyToggleValues = useMemo<Record<string, boolean>>(() => ({}), []);

    return (
        <FillPage className="gap-3">
            <PageHeader
                title={t("title")}
                subtitle={t("subtitle")}
                primaryAction={
                    <Button
                        variant="primary"
                        size="sm"
                        onClick={() => openNewCustomer({})}
                        onPointerEnter={prefetchNewCustomer}
                        onFocus={prefetchNewCustomer}
                    >
                        <Plus aria-hidden="true" />
                        {t("newCustomer")}
                    </Button>
                }
            />

            <SampleNotice kind="customers" rows={result?.data ?? []} />

            <CustomerStatusTabs
                value={tv.tab}
                onChange={(next) => {
                    tv.setTab(next);
                }}
                counts={counts}
                locale={locale}
                t={t}
            />

            <DataTable<AdminCustomer>
                caption={t("title")}
                data={result?.data ?? []}
                columns={columns}
                getRowId={getCustomerRowId}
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
                isError={isError}
                onRetry={() => refetch()}
                onClearFilters={clearAllFilters}
                hasActiveFilters={hasActiveFilters}
                emptyIllustration="customers"
                emptyAction={{ label: t("emptyCta"), onClick: () => openNewCustomer({}) }}
                renderCard={renderCard}
                onRowOpen={(row) => router.push(routes.customers.detail.generate({ id: row.id }) as never)}
                toolbar={
                    <div className="flex flex-col gap-2">
                        <DataTableToolbar
                            searchPlaceholder={t("search")}
                            q={tv.q}
                            onQChange={tv.setQ}
                            facets={facets}
                            facetValues={facetValues}
                            onFacetValuesChange={setFacetValues}
                            toggles={[]}
                            toggleValues={emptyToggleValues}
                            onToggleChange={() => {}}
                            dateFacets={dateFacets}
                            dateFacetValues={dateFacetValues}
                            onDateFacetChange={setDateFacet}
                            locale={locale}
                            hasActiveFilters={hasActiveFilters}
                            onClearAll={clearAllFilters}
                            filterPanel={filterPanelLabels}
                            onRefresh={() => refetch()}
                            labels={{
                                clearAll: t("toolbar.clearAll"),
                                refresh: t("refresh"),
                                selectedCount: (n: number) => t("bulk.selectedCount", { count: n }),
                                clearFilter: t("toolbar.clearFilter"),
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
                                        trigger: t("toolbar.viewOptions"),
                                        densityHeading: t("toolbar.density"),
                                        density: {
                                            comfortable: t("toolbar.densityComfortable"),
                                            cozy: t("toolbar.densityCozy"),
                                            compact: t("toolbar.densityCompact"),
                                        },
                                        columnsHeading: t("toolbar.columns"),
                                    }}
                                />
                            }
                        />
                    </div>
                }
                bulkActions={({ selectedIds, clearSelection }) => (
                    <CustomerBulkActions selectedIds={selectedIds} onClear={clearSelection} t={(key, values) => t(key, values)} />
                )}
                labels={{
                    empty: { title: t("empty"), description: t("emptyDescription") },
                    filtered: { title: t("emptyFiltered"), description: t("emptyFilteredHint") },
                    clearFiltersLabel: t("toolbar.clearAll"),
                    errorTitle: t("errorTitle"),
                    errorRetry: t("errorRetry"),
                    pagination: {
                        rowsPerPage: t("pagination.rowsPerPage"),
                        showing: (from, to, total) =>
                            t("pagination.showing", {
                                from: formatNumber(from, locale),
                                to: formatNumber(to, locale),
                                total: formatNumber(total, locale),
                            }),
                        selectedOf: (selected, total) =>
                            t("pagination.selectedOf", {
                                selected: formatNumber(selected, locale),
                                total: formatNumber(total, locale),
                            }),
                        first: t("pagination.first"),
                        previous: t("pagination.previous"),
                        next: t("pagination.next"),
                        last: t("pagination.last"),
                        pageOf: (page, lastPage) =>
                            t("pagination.pageOf", {
                                page: formatNumber(page, locale),
                                lastPage: formatNumber(lastPage, locale),
                            }),
                    },
                }}
                formatNumber={(value: number) => formatNumber(value, locale)}
            />

            <OverlayTarget target={pendingConfirm}>
                {(target, { open }) => (
                    <ConfirmDialog
                        open={open}
                        onOpenChange={(next) => {
                            if (!next) setPendingConfirm(null);
                        }}
                        title={
                            target.kind === "forceSuspend"
                                ? t("rowActions.suspendActiveOrdersConfirm")
                                : t("rowActions.deleteConfirm")
                        }
                        description={target.kind === "delete" ? t("feedback.deleteBody") : undefined}
                        confirmLabel={target.kind === "forceSuspend" ? t("feedback.suspendAnyway") : t("rowActions.delete")}
                        cancelLabel={t("bulk.cancel")}
                        tone={target.kind === "forceSuspend" ? "warning" : "danger"}
                        onConfirm={() => confirmPendingRow(target)}
                    />
                )}
            </OverlayTarget>
        </FillPage>
    );
}
