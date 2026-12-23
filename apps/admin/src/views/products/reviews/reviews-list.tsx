"use client";

import { FillPage } from "@raayti/panel-kit";
import type { Locale } from "@raayti/shared/i18n";
import { useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { parseAsString } from "nuqs";
import { memo, useCallback, useMemo, useState } from "react";

import { CountTabs } from "#/components/CountTabs";
import { ListScopeBar, ScopeMedia } from "#/components/list-scope/list-scope-bar";
import { useProductScopeRecord } from "#/components/list-scope/scope-records";
import { PageHeader } from "#/components/PageHeader";
import { RatingStars } from "#/components/rating-stars";
import { StatusBadge } from "#/components/StatusBadge";
import { IconButton } from "#/components/ui/button";
import {
    buildFilterChips,
    type ColumnDef,
    DataTable,
    DataTableToolbar,
    DataTableViewOptions,
    type Row,
    useColumnState,
    useFilterPanelLabels,
    useSelectionState,
} from "#/components/ui/data-grid";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "#/components/ui/dropdown-menu";
import { toast } from "#/components/ui/toast";
import { MoreHorizontal, Package } from "#/icons";
import { formatDate, formatNumber, formatRelativeTime } from "#/lib/format";
import { Link, useRouter } from "#/lib/i18n/navigation";
import { useDeleteReviews, useModerateReview, useRestoreReviews, useTrashReviews } from "#/lib/reviews/mutations";
import { ReviewsExportTooLarge, useExportReviews, useReviewCountsByStatus, useReviewsList } from "#/lib/reviews/queries";
import { routes } from "#/lib/routes";
import {
    type FacetColumnMap,
    scopeIdFrom,
    useFacetValuesFromQuery,
    useListSort,
    useSetFacetValue,
    useTableView,
    withoutScope,
} from "#/lib/table-view";
import type { AdminReview, ReviewStatus } from "#/lib/types";
import { quickEditSheet } from "#/views/products/list/quick-edit/quick-edit-sheet-definition";

import { BulkActions } from "./bulk-actions";
import { buildReviewColumns, productLabel, reviewStatusTone } from "./columns";
import { useReviewFiltersConfig } from "./filters";
import { reviewDetailSheet } from "./review-detail-sheet-definition";
import { type PendingKind, UndoStrip } from "./undo-strip";

interface PendingEntry {
    kind: PendingKind;
    /** Snapshot of the row at the moment the action fired — keeps the row visible after the mutation flips its status. */
    review: AdminReview;
    /** 1-indexed slot the row occupied in the rendered list, so the strip stays roughly where it was. */
    originalIndex: number;
}

const TABLE_ID = "products.reviews";
/** Module-level so the hook keeps one parser identity across renders. */
const TABLE_VIEW_OPTIONS = { extras: { q: parseAsString.withDefault("") } };
const STATUS_TABS: (ReviewStatus | "any")[] = ["any", "pending", "approved", "spam", "trash"];

/**
 * Every facet rides the grammar as `filter[]`; the search (`q`) is the endpoint's only extra. `rating` and `product` (→ `product_id`) project onto columns here; the
 * status tab and the `verified` toggle are handled inline (status because of the spam/trash split,
 * verified because it's a boolean column toggle).
 */
const FACET_COLUMN_MAP: FacetColumnMap = {
    rating: { field: "rating", op: "in" },
    product: { field: "product_id", op: "in" },
};

/** Stable empty row list, so the merged rows and `pinPending` keep their identity while loading. */
const NO_ROWS: AdminReview[] = [];

/** Stable row id accessor, so DataTable doesn't receive a new `getRowId` every render. */
const getReviewRowId = (row: AdminReview) => String(row.id);

/**
 * Top-level client component for the Reviews moderation page. Mirrors the products list shape —
 * URL-backed pagination/sort/filter via {@link useDataTable}, status tabs, faceted toolbar, an
 * inline Reply/Quick-Edit sub-row, and a bulk-action bar tailored to the active tab.
 *
 * Filters, search and sort all run on the server, so the tab counts and the CSV export cover the whole
 * list, not the page on screen.
 */
export function ReviewsList() {
    const t = useTranslations("Reviews.list");
    const statusT = useTranslations("ReviewStatus");
    const locale = useLocale() as Locale;
    const router = useRouter();
    const queryClient = useQueryClient();

    const { facets, toggles } = useReviewFiltersConfig();

    /** The URL holds the grammar (filter[]/sort[]/page/limit) and `q`. The status tab is a real server
     *  status (`pending`/`approved`/`spam`/`trash`) in `filter[]`. */
    const tv = useTableView(TABLE_VIEW_OPTIONS);
    const { q, setQ } = tv;
    const search = q.trim().slice(0, 120) || undefined;

    /**
     * One product's reviews (the product page's rating tile links here): `product_id` naming exactly
     * one product is a scope, shown by the scope bar and never as a facet chip; two or more are an
     * ordinary product facet.
     */
    const productScopeId = scopeIdFrom(tv.query.filter, "product_id");
    const productScope = useProductScopeRecord(productScopeId);
    const clearScope = useCallback(() => tv.setFilter(withoutScope(tv.query.filter, "product_id")), [tv]);

    const ui = useColumnState({ id: TABLE_ID, defaultColumnVisibility: {} });
    const selection = useSelectionState();

    /** The active tab IS the `filter[]=status:eq:…` value — all four moderation states are real
     *  server statuses now. No `filter[]` status entry = the "All" tab. */
    const status: ReviewStatus | "any" = useMemo(() => {
        const entry = tv.query.filter.find((f) => f.field === "status" && f.op === "eq");
        const value = entry?.value;
        if (value === "pending" || value === "approved" || value === "spam" || value === "trash") return value;
        return "any";
    }, [tv.query.filter]);

    /** `rating` + `product` project onto `filter[]`; `verified` is a boolean column toggle. */
    const facetValues = useFacetValuesFromQuery(tv.query, FACET_COLUMN_MAP);
    const setFacetValues = useSetFacetValue(tv.query, tv.setFilter, FACET_COLUMN_MAP);

    const verifiedActive = useMemo(
        () => tv.query.filter.some((f) => f.field === "verified" && f.op === "eq" && f.value === true),
        [tv.query.filter],
    );
    const toggleValues = useMemo<Record<string, boolean>>(() => ({ verified: verifiedActive }), [verifiedActive]);
    const setToggleValue = useCallback(
        (key: string, value: boolean) => {
            if (key !== "verified") return;
            const others = tv.query.filter.filter((f) => f.field !== "verified");
            tv.setFilter(value ? [...others, { field: "verified", op: "eq", value: true }] : others);
        },
        [tv],
    );

    const { sort, setSort } = useListSort(tv.query.sort, tv.setSort, "admin/reviews");

    const { data: statusCounts } = useReviewCountsByStatus(tv.query.filter, search);

    /** The toolbar's facets as chips; the product facet is the scope while it names one product. */
    const chipFacets = useMemo(
        () => (productScopeId === null ? facets : facets.filter((facet) => facet.paramKey !== "product")),
        [facets, productScopeId],
    );
    const productFacetCount = productScopeId === null ? (facetValues.product?.length ?? 0) : 0;
    /** Writes back without the scope's override, so leaving the scope shows the product column as the owner left it. */
    const savedProductColumn = ui.columnVisibility.product;
    const setColumnVisibility = useCallback(
        (next: Record<string, boolean>) => {
            if (productScopeId === null) {
                ui.setColumnVisibility(next);
                return;
            }
            const { product: _scoped, ...rest } = next;
            ui.setColumnVisibility(savedProductColumn === undefined ? rest : { ...rest, product: savedProductColumn });
        },
        [productScopeId, ui.setColumnVisibility, savedProductColumn],
    );
    /** Every row of a scoped list is the same product, so its column steps aside (the owner's own choice is kept). */
    const columnVisibility = useMemo(
        () => (productScopeId === null ? ui.columnVisibility : { ...ui.columnVisibility, product: false }),
        [productScopeId, ui.columnVisibility],
    );

    const { data, isPending, isPlaceholderData, isError, refetch } = useReviewsList({
        query: tv.query,
        search,
        tab: status,
    });

    const baseRows = data?.data ?? NO_ROWS;
    const meta = data?.meta ?? { page: tv.query.page, limit: tv.query.limit, total: 0, lastPage: 1 };

    const hasActiveFilters = useMemo(
        () =>
            q.length > 0 || (facetValues.rating?.length ?? 0) > 0 || productFacetCount > 0 || verifiedActive || status !== "any",
        [q, facetValues.rating, productFacetCount, verifiedActive, status],
    );

    /**
     * A moderation tab that is empty with nothing else narrowing it is good news (nothing waiting,
     * no spam, an empty trash): the grid shows an all-clear state instead of "no results".
     */
    const clearQueue =
        status !== "any" &&
        status !== "approved" &&
        hasActiveFilters &&
        q.length === 0 &&
        !verifiedActive &&
        (facetValues.rating?.length ?? 0) === 0 &&
        productFacetCount === 0
            ? status
            : undefined;

    /** Clear every toolbar filter, the search AND the status tab (back to "All"), keeping only the product scope (the scope bar owns leaving it). */
    const filterPanelLabels = useFilterPanelLabels();

    const clearAllFilters = useCallback(() => {
        tv.patch({
            query: { filter: tv.query.filter.filter((f) => productScopeId !== null && f.field === "product_id") },
            extras: { q: "" },
        });
    }, [tv, productScopeId]);

    /**
     * Rows that have been trashed or marked-as-spam through the row UI sit in this map. The
     * underlying mutation has already fired — we just keep the snapshot around so the row stays
     * visible (replaced by an undo strip) until the operator clicks Undo, dismisses it, or
     * navigates away. Bulk actions skip this pattern; they use the toast Undo instead.
     */
    const [pendingUndo, setPendingUndo] = useState<Map<number, PendingEntry>>(() => new Map());

    /**
     * Merge the snapshotted pending rows back into the rendered list at (or near) their original
     * positions, so the undo strip appears in place — not pinned at the top or bottom.
     */
    const rows = useMemo(() => {
        if (pendingUndo.size === 0) return baseRows;
        /**
         * Drop every pending row from its natural (refetched) position first, THEN re-insert each
         * at the slot it occupied when the operator acted. Without the removal, a spam'd row that
         * the refetch still returns (the "All" query only hides trash, not spam) re-sorts to the
         * bottom after the invalidation — the row would flash in place, then jump down.
         */
        const pendingIds = new Set(pendingUndo.keys());
        const merged: AdminReview[] = baseRows.filter((row) => !pendingIds.has(row.id));
        const entries = Array.from(pendingUndo.values()).sort((a, b) => a.originalIndex - b.originalIndex);
        for (const entry of entries) {
            const insertAt = Math.min(Math.max(0, entry.originalIndex), merged.length);
            merged.splice(insertAt, 0, entry.review);
        }
        return merged;
    }, [baseRows, pendingUndo]);

    /**
     * The review open in the detail sheet. Rows stay one line; the full text, pros / cons, reviewer,
     * timeline, reply thread and moderation live in the sheet (row click, or Reply from the menu).
     */
    const detail = reviewDetailSheet.useSheet();
    const openReviewId = detail.params?.id ?? null;
    const { open: openDetailSheet, close: closeDetail } = detail;
    const [focusReply, setFocusReply] = useState(false);
    const openDetail = useCallback(
        (review: AdminReview, reply = false) => {
            setFocusReply(reply);
            openDetailSheet({ id: review.id });
        },
        [openDetailSheet],
    );
    /**
     * The grid marks the open review's row (`expandedRowId` with no sub-row renderer) and its `e` key
     * opens or closes the sheet for the focused row, like quick edit on the products list. The old
     * inline quick edit panel is gone: the API's review PATCH only changes the status, so its rating,
     * body and reviewer fields never saved; moderation and the reply live in this sheet.
     */
    const onOpenRowChange = useCallback(
        (rowId: string | undefined) => {
            const review = rowId === undefined ? undefined : rows.find((row) => String(row.id) === rowId);
            if (review === undefined) closeDetail();
            else openDetail(review);
        },
        [rows, closeDetail, openDetail],
    );

    const onHideColumn = useCallback(
        (id: string) => ui.setColumnVisibility({ ...ui.columnVisibility, [id]: false }),
        [ui.setColumnVisibility, ui.columnVisibility],
    );

    const { mutateAsync: moderateReview } = useModerateReview();
    const { mutateAsync: trashReviews } = useTrashReviews();
    const { mutateAsync: restoreReviews } = useRestoreReviews();
    const { mutateAsync: deleteReviews } = useDeleteReviews();

    const runModerate = useCallback(
        async (id: number, sdkStatus: "approved" | "pending" | "spam" | "trash", okMessage: string) => {
            try {
                await moderateReview({ id, status: sdkStatus });
                toast.add({ title: okMessage, timeout: 2500, data: { tone: "success" } });
            } catch {
                toast.add({ title: t("saveFailed"), timeout: 4000, data: { tone: "error" } });
            }
        },
        [moderateReview, t],
    );

    const onApprove = useCallback((review: AdminReview) => runModerate(review.id, "approved", t("approved")), [runModerate, t]);
    const onUnapprove = useCallback(
        (review: AdminReview) => runModerate(review.id, "pending", t("unapproved")),
        [runModerate, t],
    );

    /**
     * Trash and Spam fire the mutation immediately and pin the row to the {@link pendingUndo}
     * map. The row's regular cells are replaced by an undo strip via `renderRowOverride`; the
     * strip stays until the operator acts (Undo / dismiss) or navigates away — no timer, no
     * auto-commit. Restore + Unspam are real API calls, so the Undo button just kicks the
     * reverse mutation.
     */
    const pinPending = useCallback(
        (review: AdminReview, kind: PendingKind) => {
            const idx = baseRows.findIndex((row) => row.id === review.id);
            const originalIndex = idx >= 0 ? idx : Number.MAX_SAFE_INTEGER;
            setPendingUndo((prev) => {
                const next = new Map(prev);
                next.set(review.id, { kind, review, originalIndex });
                return next;
            });
        },
        [baseRows],
    );

    const clearPending = useCallback((id: number) => {
        setPendingUndo((prev) => {
            if (!prev.has(id)) return prev;
            const next = new Map(prev);
            next.delete(id);
            return next;
        });
    }, []);

    const onMarkSpam = useCallback(
        async (review: AdminReview) => {
            pinPending(review, "spam");
            try {
                await moderateReview({ id: review.id, status: "spam" });
            } catch {
                clearPending(review.id);
                toast.add({ title: t("saveFailed"), timeout: 4000, data: { tone: "error" } });
            }
        },
        [clearPending, moderateReview, pinPending, t],
    );
    const onUnspam = useCallback((review: AdminReview) => runModerate(review.id, "pending", t("unspammed")), [runModerate, t]);
    const onTrash = useCallback(
        async (review: AdminReview) => {
            pinPending(review, "trash");
            try {
                await trashReviews({ ids: [review.id] });
            } catch {
                clearPending(review.id);
                toast.add({ title: t("saveFailed"), timeout: 4000, data: { tone: "error" } });
            }
        },
        [clearPending, pinPending, t, trashReviews],
    );

    const onPendingUndo = useCallback(
        async (id: number) => {
            const entry = pendingUndo.get(id);
            if (entry === undefined) return;
            clearPending(id);
            try {
                if (entry.kind === "trash") {
                    await restoreReviews({ ids: [id] });
                } else {
                    await moderateReview({ id, status: "pending" });
                }
            } catch {
                toast.add({ title: t("saveFailed"), timeout: 4000, data: { tone: "error" } });
            }
        },
        [clearPending, moderateReview, pendingUndo, restoreReviews, t],
    );
    const onRestore = useCallback(
        async (review: AdminReview) => {
            try {
                await restoreReviews({ ids: [review.id] });
                toast.add({ title: t("restored"), timeout: 2500, data: { tone: "success" } });
            } catch {
                toast.add({ title: t("saveFailed"), timeout: 4000, data: { tone: "error" } });
            }
        },
        [restoreReviews, t],
    );
    const onDelete = useCallback(
        async (review: AdminReview) => {
            try {
                await deleteReviews({ ids: [review.id] });
                toast.add({ title: t("deleted"), timeout: 2500, data: { tone: "success" } });
            } catch {
                toast.add({ title: t("saveFailed"), timeout: 4000, data: { tone: "error" } });
            }
        },
        [deleteReviews, t],
    );

    const onCopyEmail = useCallback(() => toast.add({ title: t("emailCopied"), timeout: 2000, data: { tone: "success" } }), [t]);
    const onCopyId = useCallback(() => toast.add({ title: t("idCopied"), timeout: 2000, data: { tone: "success" } }), [t]);
    const onOpenProduct = useCallback(
        (review: AdminReview) => router.push(routes.products.detail.generate({ id: review.productId }) as never),
        [router],
    );

    const columns: ColumnDef<AdminReview>[] = useMemo(
        () =>
            buildReviewColumns({
                locale,
                sort,
                onSort: setSort,
                onHideColumn,
                onApprove,
                onUnapprove,
                onMarkSpam,
                onUnspam,
                onTrash,
                onRestore,
                onDelete,
                onReply: (review) => openDetail(review, true),
                onCopyEmail,
                onCopyId,
                onOpenProduct,
                t,
                statusT,
                sortLabels: { asc: t("sortAsc"), desc: t("sortDesc"), hide: t("hideColumn") },
            }),
        [
            locale,
            onApprove,
            onCopyEmail,
            onCopyId,
            onDelete,
            onHideColumn,
            onMarkSpam,
            onOpenProduct,
            onRestore,
            openDetail,
            onTrash,
            onUnapprove,
            onUnspam,
            statusT,
            t,
            sort,
            setSort,
        ],
    );

    const onOpenCard = useCallback((review: AdminReview) => openDetail(review), [openDetail]);
    const renderCard = useCallback(
        (row: Row<AdminReview>) => <ReviewCard row={row.original} onOpen={onOpenCard} locale={locale} statusT={statusT} />,
        [onOpenCard, locale, statusT],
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

    /** Map a tab click to its real server status `filter[]` entry. "All" drops the status filter
     *  (the client select hides trashed rows for that view). Pending undo strips are contextual to
     *  the tab they were created on — dismiss them on navigation so the destination tab shows the
     *  affected row normally (e.g. a just-spammed row appears as a regular row on the Spam tab). */
    const onTabChange = useCallback(
        (value: string) => {
            setPendingUndo(new Map());
            const others = tv.query.filter.filter((f) => f.field !== "status");
            if (value === "any") {
                tv.setFilter(others);
                return;
            }
            tv.setFilter([...others, { field: "status", op: "eq", value }]);
        },
        [tv],
    );

    const exportReviews = useExportReviews();
    /** The list on screen, every page of it: its filters, search and sort. */
    const runExport = async () => {
        const toastId = toast.add({ title: t("exportRunning"), timeout: 0, data: { tone: "loading" } });
        try {
            const count = await exportReviews.mutateAsync({ query: tv.query, search });
            toast.update(toastId, {
                title: t("exportDone", { count: formatNumber(count, locale) }),
                timeout: 3500,
                data: { tone: "success" },
            });
        } catch (error) {
            const tooLarge = error instanceof ReviewsExportTooLarge;
            toast.update(toastId, {
                title: t(tooLarge ? "exportTooLarge" : "exportFailed"),
                timeout: 6000,
                data: { tone: "error" },
            });
        }
    };

    const headerSubtitle =
        data === undefined ? t("loadingTotal") : t("totalReviews", { count: formatNumber(meta.total, locale) });

    /** Search, rating, a multi-product selection and «verified» as chips: the toolbar row and the empty state name the same filters. */
    const filterChips = useMemo(
        () =>
            buildFilterChips({
                q,
                onQChange: setQ,
                facets: chipFacets,
                facetValues,
                onFacetValuesChange: setFacetValues,
                toggles,
                toggleValues,
                onToggleChange: setToggleValue,
            }),
        [q, chipFacets, facetValues, setFacetValues, toggles, toggleValues, setToggleValue, setQ],
    );
    const productHref = productScopeId === null ? undefined : routes.products.detail.generate({ id: productScopeId });
    /** A product with no reviews at all: say so, and offer the way out (all reviews) and back (the product). */
    const scopedEmpty = productScopeId !== null && !hasActiveFilters;
    const emptyCopy = ((): { title: string; description: string } => {
        if (clearQueue !== undefined) {
            return { title: t(`emptyQueue.${clearQueue}.title`), description: t(`emptyQueue.${clearQueue}.description`) };
        }
        if (scopedEmpty) return { title: t("scope.emptyTitle"), description: t("scope.emptyDescription") };
        return { title: t("empty"), description: t("emptyDescription") };
    })();

    return (
        <FillPage className="gap-3">
            <PageHeader
                title={productScopeId === null ? t("title") : t("scope.title")}
                subtitle={headerSubtitle}
                back={productHref === undefined ? undefined : { href: productHref, label: t("scope.back") }}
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
                                disabled={exportReviews.isPending}
                                disabledReason={exportReviews.isPending || meta.total > 0 ? undefined : t("exportEmpty")}
                                onClick={() => void runExport()}
                            >
                                {t("export")}
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => refetch()}>{t("refresh")}</DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                }
            />

            {productScopeId === null ? null : (
                <ListScopeBar
                    label={t("scope.kind")}
                    name={productScope?.name}
                    href={productHref}
                    hrefLabel={productScope === undefined ? undefined : t("scope.open", { name: productScope.name })}
                    media={<ScopeMedia src={productScope?.image} icon={<Package />} />}
                    summary={
                        statusCounts?.any === undefined
                            ? undefined
                            : t("totalReviews", { count: formatNumber(statusCounts.any, locale) })
                    }
                    clearLabel={t("scope.showAll")}
                    onClear={clearScope}
                />
            )}

            <CountTabs
                aria-label={t("title")}
                value={status}
                onChange={onTabChange}
                locale={locale}
                tabs={STATUS_TABS.map((value) => ({
                    key: value,
                    label: value === "any" ? statusT("any") : statusT(value as ReviewStatus),
                    count: statusCounts?.[value],
                }))}
            />

            <DataTable<AdminReview>
                caption={t("title")}
                data={rows}
                columns={columns}
                getRowId={getReviewRowId}
                meta={meta}
                limitOptions={[10, 20, 50, 100]}
                onPageChange={tv.setPage}
                onLimitChange={tv.setLimit}
                sort={sort}
                onSortChange={setSort}
                selectedIds={selection.selectedIds}
                onSelectedIdsChange={selection.setSelected}
                columnVisibility={columnVisibility}
                onColumnVisibilityChange={setColumnVisibility}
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
                hasActiveFilters={hasActiveFilters && clearQueue === undefined}
                onClearFilters={clearAllFilters}
                emptyIllustration="reviews"
                emptyAllClear={clearQueue !== undefined}
                emptyAction={scopedEmpty ? { label: t("scope.showAll"), onClick: clearScope } : undefined}
                emptySecondaryAction={
                    scopedEmpty && productHref !== undefined ? { label: t("scope.openProduct"), href: productHref } : undefined
                }
                activeFilterChips={[
                    ...(status === "any" ? [] : [{ key: "status", label: statusT(status), onRemove: () => onTabChange("any") }]),
                    ...filterChips,
                ]}
                expandedRowId={openReviewId === null ? undefined : String(openReviewId)}
                onExpandedRowIdChange={onOpenRowChange}
                onRowOpen={openDetail}
                renderRowOverride={(row: Row<AdminReview>) => {
                    const entry = pendingUndo.get(row.original.id);
                    if (entry === undefined) return undefined;
                    return (
                        <UndoStrip
                            kind={entry.kind}
                            reviewerName={entry.review.reviewerName}
                            onUndo={() => onPendingUndo(row.original.id)}
                            onDismiss={() => clearPending(row.original.id)}
                        />
                    );
                }}
                renderCard={renderCard}
                toolbar={
                    <div className="flex flex-col gap-2">
                        <DataTableToolbar
                            searchPlaceholder={t("searchPlaceholder")}
                            q={q}
                            onQChange={setQ}
                            facets={chipFacets}
                            facetValues={facetValues}
                            onFacetValuesChange={setFacetValues}
                            toggles={toggles}
                            toggleValues={toggleValues}
                            onToggleChange={setToggleValue}
                            hasActiveFilters={hasActiveFilters}
                            onClearAll={clearAllFilters}
                            chips={filterChips}
                            filterPanel={filterPanelLabels}
                            onRefresh={() => {
                                void queryClient.invalidateQueries({ queryKey: ["admin", "reviews", "list"] });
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
                    <BulkActions selectedIds={bulk.selectedIds} onClear={bulk.clearSelection} tabStatus={status} />
                )}
            />

            <quickEditSheet.Host />
            <reviewDetailSheet.Host
                rows={rows}
                focusReply={focusReply}
                onApprove={onApprove}
                onUnapprove={onUnapprove}
                onMarkSpam={onMarkSpam}
                onUnspam={onUnspam}
                onTrash={onTrash}
                onRestore={onRestore}
                onDelete={(target) => {
                    closeDetail();
                    void onDelete(target);
                }}
            />
        </FillPage>
    );
}

interface ReviewCardProps {
    row: AdminReview;
    onOpen: (row: AdminReview) => void;
    locale: Locale;
    statusT: (status: ReviewStatus) => string;
}

/**
 * Mobile card view — collapsed reviewer/product/rating/body block. Memoised: DataTable re-invokes the
 * card renderer on every commit (resize, selection), and an unchanged review shouldn't re-render.
 */
const ReviewCard = memo(function ReviewCard({ row, onOpen, locale, statusT }: ReviewCardProps) {
    const product = productLabel(row, locale);
    return (
        <article className="flex flex-col gap-1.5">
            <header className="flex items-baseline justify-between gap-2">
                <button
                    type="button"
                    onClick={() => onOpen(row)}
                    className="text-start font-medium text-foreground hover:underline"
                >
                    {row.reviewerName}
                </button>
                <RatingStars value={row.rating} size="md" label={`${row.rating} / 5`} />
            </header>
            <div className="flex min-w-0 items-center gap-2 text-muted-foreground text-meta">
                <Link
                    prefetch={false}
                    href={routes.products.detail.generate({ id: row.productId }) as never}
                    title={product}
                    className="min-w-0 truncate hover:text-foreground hover:underline"
                >
                    <bdi>{product}</bdi>
                </Link>
                <span className="shrink-0">
                    <StatusBadge tone={reviewStatusTone[row.status]}>{statusT(row.status)}</StatusBadge>
                </span>
                <time dateTime={row.createdAt} title={formatDate(row.createdAt, locale)} className="shrink-0 whitespace-nowrap">
                    {formatRelativeTime(row.createdAt, locale)}
                </time>
            </div>
            <p dir="auto" className="line-clamp-3 text-start text-muted-foreground text-ui">
                {row.body}
            </p>
            {row.reply !== null && row.reply.length > 0 && (
                <p className="line-clamp-2 text-muted-foreground text-meta">↳ {row.reply}</p>
            )}
        </article>
    );
});
