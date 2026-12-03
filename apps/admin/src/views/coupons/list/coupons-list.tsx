"use client";

import { FillPage, OverlayTarget } from "@raayti/panel-kit";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { parseAsBoolean, parseAsString, parseAsStringEnum } from "nuqs";
import { memo, useCallback, useMemo, useState } from "react";

import { PageHeader } from "#/components/PageHeader";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button } from "#/components/ui/button";
import {
    buildDataGridToolbarLabels,
    DataGridToolbar,
    DataTable,
    type FacetedFilterDef,
    type Row,
    type ToggleFilterDef,
    useColumnState,
    useFilterPanelLabels,
    useSelectionState,
} from "#/components/ui/data-grid";
import {
    CodeChip,
    DataGridCellDate,
    DataGridCellStatus,
    DataGridCellType,
    useCopyToClipboard,
} from "#/components/ui/data-grid/cells";
import { Download, Plus, Tag } from "#/icons";
import { splitBatchOutcome } from "#/lib/bulk/batch-outcome";
import { formatMoney, formatNumber, formatPercent } from "#/lib/format";
import { Link, useRouter } from "#/lib/i18n/navigation";
import { runWithToast, toastBatchResult } from "#/lib/mutation-toast";
import {
    type BulkCouponPayload,
    useBulkUpdateCoupons,
    useCouponCounts,
    useCouponsList,
    useDeleteCoupon,
} from "#/lib/queries/coupons";
import { routes } from "#/lib/routes";
import { type FacetColumnMap, useListSort, useFacetValuesFromQuery, useSetFacetValue, useTableView } from "#/lib/table-view";
import type { AdminCoupon, CouponTabKey } from "#/lib/types";
import { DuplicateCouponDialog } from "#/views/coupons/dialogs/duplicate-dialog";
import { ExpirySheet } from "#/views/coupons/dialogs/expiry-sheet";
import { QuickTestSheet } from "#/views/coupons/dialogs/quick-test-sheet";
import { COUPON_STATUS_TONE, COUPON_TYPE_INDICATOR, couponRowAccents } from "#/views/coupons/shared/coupon-row";
import { buildDuplicatePayload } from "#/views/coupons/shared/duplicate-payload";

import { CouponBulkActions } from "./bulk-actions";
import { buildCouponColumns } from "./columns";

const TABLE_ID = "admin.coupons.list";

/** Selection rides the start edge and row actions the end edge, so the edge shadows show when columns overflow. */
const COUPONS_DEFAULT_PINNING = { start: ["select"], end: ["actions"] };
const TAB_VALUES: CouponTabKey[] = ["any", "active", "scheduled", "used", "disabled", "expired", "trashed"];

/**
 * {@link useTableView} options, hoisted so their identity is stable: the hook memoises `query` and
 * every setter on `initial` / `extras`, so an inline literal rebuilt them (and with them the
 * columns) on every render.
 */
const TABLE_VIEW_OPTIONS = {
    initial: { limit: 25 },
    extras: {
        q: parseAsString.withDefault(""),
        tab: parseAsStringEnum<CouponTabKey>(TAB_VALUES).withDefault("any"),
        expiring_soon: parseAsBoolean.withDefault(false),
        has_product_constraints: parseAsBoolean.withDefault(false),
        has_category_constraints: parseAsBoolean.withDefault(false),
        has_email_restrictions: parseAsBoolean.withDefault(false),
    },
};

/** Stable row id accessor, so DataTable doesn't receive a new `getRowId` every render. */
const getCouponRowId = (row: AdminCoupon) => String(row.id);

/**
 * `discount_type` is a filterable column, so it rides the grammar as `filter[]=discount_type:in:…`
 * rather than a bespoke extra (the controller declares no `discount_type` extra — sending one would
 * 422). The toolbar facet's `paramKey` projects onto this column via the facet adapters.
 */
const FACET_COLUMN_MAP: FacetColumnMap = {
    discount_type: { field: "discount_type", op: "in" },
};

/**
 * Boolean toggles that are filterable columns → `filter[]=<col>:eq:true` (emitted only when on).
 * The remaining toggles (`expiring_soon`, `has_*`) are controller-side existence checks the runtime
 * can't model per-column, so they stay top-level extras on {@link useTableView}.
 */
const FILTER_COLUMN_TOGGLES = ["free_shipping", "individual_use", "exclude_sale_items"] as const;

import { CouponStatusTabs } from "./status-tabs";

export function CouponsListClient() {
    const locale = useLocale() as Locale;
    const t = useTranslations("Coupons");
    const router = useRouter();
    const onOpenDetail = useCallback(
        (row: AdminCoupon) => router.push(routes.coupons.detail.generate({ id: row.id }) as never),
        [router],
    );

    const tv = useTableView(TABLE_VIEW_OPTIONS);

    const ui = useColumnState({
        id: TABLE_ID,
        defaultColumnVisibility: {
            description: false,
            startsAt: false,
            minimumAmount: false,
            individualUse: false,
            freeShipping: false,
        },
        defaultPinning: COUPONS_DEFAULT_PINNING,
    });
    const selection = useSelectionState();

    const tab = tv.tab;
    const setTab = useCallback((next: CouponTabKey) => tv.setTab(next), [tv]);

    const { data: counts } = useCouponCounts();

    const facets = useMemo<FacetedFilterDef[]>(
        () => [
            {
                paramKey: "discount_type",
                label: t("filters.discountType"),
                multiple: true,
                icon: <Tag className="size-3.5" aria-hidden="true" />,
                options: ["percent", "fixed_cart", "fixed_product", "free_shipping"].map((v) => ({
                    value: v,
                    label: t(`discountType.${v}`),
                })),
            },
        ],
        [t],
    );

    const toggles = useMemo<ToggleFilterDef[]>(
        () => [
            { paramKey: "free_shipping", label: t("filters.freeShipping") },
            { paramKey: "individual_use", label: t("filters.individualUse") },
            { paramKey: "exclude_sale_items", label: t("filters.excludeSaleItems") },
            { paramKey: "expiring_soon", label: t("filters.expiringSoon") },
            { paramKey: "has_product_constraints", label: t("filters.hasProductConstraints") },
            { paramKey: "has_category_constraints", label: t("filters.hasCategoryConstraints") },
            { paramKey: "has_email_restrictions", label: t("filters.hasEmailRestrictions") },
        ],
        [t],
    );

    /** `discount_type` projects onto `filter[]=discount_type:in:…` — read from + written to the
     *  canonical query so the URL holds the grammar, not a bespoke CSV key. */
    const facetValues = useFacetValuesFromQuery(tv.query, FACET_COLUMN_MAP);
    const setFacetValues = useSetFacetValue(tv.query, tv.setFilter, FACET_COLUMN_MAP);

    /** True when a boolean column toggle has a `<col>:eq:true` entry in `filter[]`. */
    const hasColumnToggle = useCallback(
        (col: string) => tv.query.filter.some((f) => f.field === col && f.op === "eq" && f.value === true),
        [tv.query.filter],
    );

    const toggleValues = useMemo<Record<string, boolean>>(
        () => ({
            free_shipping: hasColumnToggle("free_shipping"),
            individual_use: hasColumnToggle("individual_use"),
            exclude_sale_items: hasColumnToggle("exclude_sale_items"),
            expiring_soon: tv.expiring_soon,
            has_product_constraints: tv.has_product_constraints,
            has_category_constraints: tv.has_category_constraints,
            has_email_restrictions: tv.has_email_restrictions,
        }),
        [hasColumnToggle, tv.expiring_soon, tv.has_product_constraints, tv.has_category_constraints, tv.has_email_restrictions],
    );
    const setToggleValue = useCallback(
        (key: string, value: boolean) => {
            if ((FILTER_COLUMN_TOGGLES as readonly string[]).includes(key)) {
                const others = tv.query.filter.filter((f) => f.field !== key);
                tv.setFilter(value ? [...others, { field: key, op: "eq", value: true }] : others);
                return;
            }
            switch (key) {
                case "expiring_soon":
                    tv.setExpiring_soon(value);
                    break;
                case "has_product_constraints":
                    tv.setHas_product_constraints(value);
                    break;
                case "has_category_constraints":
                    tv.setHas_category_constraints(value);
                    break;
                case "has_email_restrictions":
                    tv.setHas_email_restrictions(value);
                    break;
            }
        },
        [tv],
    );

    const { sort, setSort } = useListSort(tv.query.sort, tv.setSort, "admin/coupons");

    const {
        data: result,
        isPending,
        isPlaceholderData,
        isError,
        refetch,
    } = useCouponsList({
        query: tv.query,
        q: tv.q.length > 0 ? tv.q : undefined,
        tab,
        expiring_soon: tv.expiring_soon || undefined,
        has_product_constraints: tv.has_product_constraints || undefined,
        has_category_constraints: tv.has_category_constraints || undefined,
        has_email_restrictions: tv.has_email_restrictions || undefined,
    });

    const deleteMutation = useDeleteCoupon();
    /** Per-row updates piggyback the bulk endpoint so a single mutation hook can serve every
     * row (`useUpdateCoupon` bakes the id into the hook at creation time and can't be re-keyed). */
    const { mutateAsync: bulkUpdateCoupons } = useBulkUpdateCoupons();

    /** Row-action panels are hosted at the list level so they open inline without navigating. */
    const [quickTestRow, setQuickTestRow] = useState<AdminCoupon | null>(null);
    const [duplicateRow, setDuplicateRow] = useState<AdminCoupon | null>(null);
    const [expiryRow, setExpiryRow] = useState<AdminCoupon | null>(null);
    const [trashRow, setTrashRow] = useState<AdminCoupon | null>(null);

    /**
     * Runs a single-row batch update and reports it. The batch endpoint answers 200 even when it
     * skips the row (missing or trashed), so success is read from its `updated` list, not the status.
     */
    const runRowUpdate = useCallback(
        async (
            row: AdminCoupon,
            patch: NonNullable<BulkCouponPayload["update"]>[number],
            copy: { success: string; error: string },
        ) => {
            const result = await runWithToast(() => bulkUpdateCoupons({ update: [patch] }), { error: copy.error });
            if (result === undefined) return false;
            return toastBatchResult(splitBatchOutcome([row.id], result.updated), {
                success: () => copy.success,
                partial: () => copy.success,
                error: copy.error,
            });
        },
        [bulkUpdateCoupons],
    );

    /** Copy with the shared «کپی شد» confirmation, the same as the code cell's copy button. */
    const copyCode = useCopyToClipboard();

    const columns = useMemo(
        () =>
            buildCouponColumns({
                locale,
                sort,
                onSort: setSort,
                onHideColumn: (columnId) => ui.setColumnVisibility({ ...ui.columnVisibility, [columnId]: false }),
                sortLabels: { asc: t("sort.asc"), desc: t("sort.desc"), hide: t("sort.hide") },
                t: (key, values) => t(key, values),
                onCopyCode: copyCode,
                onDuplicate: (row) => setDuplicateRow(row),
                onQuickTest: (row) => setQuickTestRow(row),
                onToggleStatus: (row) => {
                    const next = row.status === "active" ? "disabled" : "active";
                    void runRowUpdate(
                        row,
                        { id: row.id, status: next },
                        next === "active"
                            ? { success: t("feedback.activated"), error: t("feedback.activateFailed") }
                            : { success: t("feedback.disabled"), error: t("feedback.disableFailed") },
                    );
                },
                onExtendExpiry: (row) => setExpiryRow(row),
                onSoftDelete: (row) => setTrashRow(row),
                onRestore: (row) => {
                    /** Restore = clear deleted_at via batch update endpoint, which is the cleanest path. */
                    void runRowUpdate(
                        row,
                        { id: row.id, status: row.status },
                        { success: t("feedback.restored"), error: t("feedback.restoreFailed") },
                    );
                },
            }),
        [locale, t, sort, setSort, ui.columnVisibility, ui.setColumnVisibility, copyCode, runRowUpdate],
    );

    const filterPanelLabels = useFilterPanelLabels();

    const renderCard = useCallback((row: Row<AdminCoupon>) => <CouponCard coupon={row.original} locale={locale} />, [locale]);

    const meta = result?.meta ?? { page: tv.query.page, limit: tv.query.limit, total: 0, lastPage: 1 };

    const columnVisibilityItems = useMemo(
        () => [
            { id: "code", label: t("table.code"), canHide: false },
            { id: "value", label: t("table.value"), canHide: true },
            { id: "description", label: t("table.description"), canHide: true },
            { id: "constraints", label: t("table.constraints"), canHide: true },
            { id: "usage", label: t("table.usage"), canHide: true },
            { id: "startsAt", label: t("table.startsAt"), canHide: true },
            { id: "expiresAt", label: t("table.expiresAt"), canHide: true },
            { id: "createdAt", label: t("table.createdAt"), canHide: true },
            { id: "minimumAmount", label: t("table.minimumAmount"), canHide: true },
            { id: "freeShipping", label: t("table.freeShipping"), canHide: true },
            { id: "individualUse", label: t("table.individualUse"), canHide: true },
            { id: "status", label: t("table.status"), canHide: true },
        ],
        [t],
    );

    /** `DataGridToolbar` computes hasActiveFilters + chips internally; we keep a local copy of the
     * flag for the table's empty-state branch. */
    const hasActiveFilters =
        tv.q.length > 0 ||
        tv.tab !== "any" ||
        Object.values(facetValues).some((arr) => Array.isArray(arr) && arr.length > 0) ||
        Object.values(toggleValues).some((v) => v === true);

    const clearAllFilters = useCallback(() => {
        tv.resetFilters({
            q: "",
            tab: "any",
            expiring_soon: false,
            has_product_constraints: false,
            has_category_constraints: false,
            has_email_restrictions: false,
        });
    }, [tv]);

    return (
        <FillPage className="gap-3">
            <PageHeader
                title={t("title")}
                subtitle={t("subtitle")}
                actions={
                    <Button asChild variant="outline" size="sm">
                        <a
                            href={buildExportUrl({
                                tab,
                                q: tv.q,
                                discountType: facetValues.discount_type,
                            })}
                            download
                        >
                            <Download aria-hidden="true" />
                            {t("exportCsv")}
                        </a>
                    </Button>
                }
                primaryAction={
                    <Button variant="primary" size="sm" asChild>
                        <Link href={routes.coupons.create.generate()}>
                            <Plus aria-hidden="true" />
                            {t("newCoupon")}
                        </Link>
                    </Button>
                }
            />

            <CouponStatusTabs
                value={tab}
                onChange={(next) => {
                    setTab(next);
                }}
                counts={counts}
                locale={locale}
                t={(key) => t(key)}
            />

            <DataTable<AdminCoupon>
                caption={t("title")}
                data={result?.data ?? []}
                columns={columns}
                getRowId={getCouponRowId}
                meta={meta}
                limitOptions={[10, 25, 50, 100]}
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
                emptyIllustration="coupons"
                emptyAction={{ label: t("emptyCta"), href: routes.coupons.create.generate() }}
                onRowOpen={onOpenDetail}
                bulkActions={({ selectedIds, clearSelection }) => (
                    <CouponBulkActions
                        selectedIds={selectedIds}
                        onClear={clearSelection}
                        tab={tab}
                        t={(key, values) => t(key, values)}
                    />
                )}
                renderCard={renderCard}
                toolbar={
                    <DataGridToolbar
                        q={tv.q}
                        onQChange={tv.setQ}
                        facets={facets}
                        facetValues={facetValues}
                        onFacetValuesChange={setFacetValues}
                        toggles={toggles}
                        toggleValues={toggleValues}
                        onToggleChange={setToggleValue}
                        columns={columnVisibilityItems}
                        columnVisibility={ui.columnVisibility}
                        onColumnVisibilityChange={ui.setColumnVisibility}
                        columnOrder={ui.columnOrder}
                        onColumnOrderChange={ui.setColumnOrder}
                        pinnedIds={ui.pinnedIds}
                        onReset={ui.reset}
                        density={ui.density}
                        onDensityChange={ui.setDensity}
                        onRefresh={() => refetch()}
                        labels={buildDataGridToolbarLabels(t, t("search"))}
                        filterPanel={filterPanelLabels}
                    />
                }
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

            <OverlayTarget target={quickTestRow}>
                {(row, { open }) => (
                    <QuickTestSheet open={open} onOpenChange={(next) => !next && setQuickTestRow(null)} couponId={row.id} />
                )}
            </OverlayTarget>
            <OverlayTarget target={duplicateRow}>
                {(row, { open }) => (
                    <DuplicateCouponDialog
                        open={open}
                        onOpenChange={(next) => !next && setDuplicateRow(null)}
                        sourceCoupon={row}
                        sourcePayload={buildDuplicatePayload(row)}
                    />
                )}
            </OverlayTarget>
            <OverlayTarget target={expiryRow}>
                {(row, { open }) => (
                    <ExpirySheet
                        open={open}
                        onOpenChange={(next) => !next && setExpiryRow(null)}
                        currentExpiresAt={row.expiresAt ? row.expiresAt.slice(0, 10) : ""}
                        onApply={async (nextDate) => {
                            const applied = await runRowUpdate(
                                row,
                                { id: row.id, expires_at: nextDate },
                                { success: t("feedback.expiryUpdated"), error: t("feedback.expiryFailed") },
                            );
                            /** Throwing keeps the sheet open (it swallows the rejection) after the error toast. */
                            if (!applied) throw new Error("expiry update failed");
                            setExpiryRow(null);
                        }}
                    />
                )}
            </OverlayTarget>
            <OverlayTarget target={trashRow}>
                {(row, { open }) => (
                    <ConfirmDialog
                        open={open}
                        onOpenChange={(next) => {
                            if (!next) setTrashRow(null);
                        }}
                        title={t("rowActions.deleteConfirm")}
                        description={<bdi dir="ltr">{row.code}</bdi>}
                        confirmLabel={t("rowActions.delete")}
                        cancelLabel={t("bulk.cancel")}
                        tone="danger"
                        onConfirm={() =>
                            runWithToast(
                                () => deleteMutation.mutateAsync(row.id),
                                { success: t("feedback.deleted"), error: t("feedback.deleteFailed") },
                                { rethrow: true },
                            )
                        }
                    />
                )}
            </OverlayTarget>
        </FillPage>
    );
}

interface CouponCardProps {
    coupon: AdminCoupon;
    locale: Locale;
}

/**
 * Mobile card for one coupon. Memoised: DataTable re-invokes the card renderer on every commit
 * (resize, selection), and an unchanged coupon shouldn't re-run its formatters.
 */
const CouponCard = memo(function CouponCard({ coupon, locale }: CouponCardProps) {
    const t = useTranslations("Coupons");
    const cellsT = useTranslations("DataGrid.cells");
    const accents = couponRowAccents(coupon);
    const label = t(`discountType.${coupon.discountType}`);
    const value =
        coupon.discountType === "free_shipping"
            ? label
            : coupon.discountType === "percent"
              ? formatPercent(coupon.amountPercent ?? 0, locale)
              : formatMoney(coupon.amountMinor ?? 0, locale);
    return (
        <Link prefetch={false} href={routes.coupons.detail.generate({ id: coupon.id }) as never} className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-3">
                <CodeChip identity>{coupon.code}</CodeChip>
                <DataGridCellStatus tone={COUPON_STATUS_TONE[accents.status]}>
                    {t(`statusBadge.${accents.status}`)}
                </DataGridCellStatus>
            </div>
            <DataGridCellType
                indicator={COUPON_TYPE_INDICATOR[coupon.discountType]}
                label={label}
                muted={!accents.typeTinted}
                value={value}
            />
            <div className="flex items-center justify-between text-meta tabular-nums">
                <span>
                    <span className="font-medium text-foreground">{formatNumber(coupon.usageCount, locale)}</span>
                    <span className="ms-1 text-muted-foreground">
                        {coupon.usageLimitGlobal === null
                            ? `· ${cellsT("uncapped")}`
                            : cellsT("outOf", { max: formatNumber(coupon.usageLimitGlobal, locale) })}
                    </span>
                </span>
                {coupon.expiresAt === null ? (
                    <span className="text-muted-foreground">{t("neverExpires")}</span>
                ) : (
                    <DataGridCellDate
                        value={coupon.expiresAt}
                        locale={locale}
                        kind="deadline"
                        signalledElsewhere={accents.status === "expired"}
                        tone={accents.expiry}
                    />
                )}
            </div>
        </Link>
    );
});

/**
 * Build a same-origin export URL with the current filter state forwarded as query params. The
 * admin proxy already attaches the bearer token so a plain `<a download>` works — no SDK call
 * needed for the CSV stream.
 *
 * The export endpoint (`AdminCouponsController#exportCsv`) reads its own param vocabulary —
 * `q` + `tab` + a `discount_type` CSV — NOT the list's `filter[]` grammar, so the URL here is 1:1
 * with what that endpoint parses. Bringing export onto `filter[]` would need a backend change.
 */
function buildExportUrl(args: { tab?: string; q?: string; discountType?: string[] }): string {
    const params = new URLSearchParams();
    if (args.tab && args.tab !== "any") params.set("tab", args.tab);
    if (args.q && args.q.length > 0) params.set("q", args.q);
    if (args.discountType && args.discountType.length > 0) params.set("discount_type", args.discountType.join(","));
    const qs = params.toString();
    return qs.length > 0 ? `/api/admin/coupons/export?${qs}` : "/api/admin/coupons/export";
}
