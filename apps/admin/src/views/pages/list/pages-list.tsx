"use client";

import { FillPage, OverlayTarget } from "@raayti/panel-kit";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { parseAsString, parseAsStringEnum } from "nuqs";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useEditingLocale } from "#/components/localized";
import { PageHeader } from "#/components/PageHeader";
import { Button, Anchor } from "#/components/ui/button";
import {
    buildDataGridToolbarLabels,
    DataGridToolbar,
    DataTable,
    type Row,
    useColumnState,
    useSelectionState,
} from "#/components/ui/data-grid";
import { toast } from "#/components/ui/toast";
import { ExternalLink, Info, Palette, Plus, Sparkles } from "#/icons";
import { formatDate, formatNumber } from "#/lib/format";
import { Link, useRouter } from "#/lib/i18n/navigation";
import { runWithToast } from "#/lib/mutation-toast";
import { pageTitle, readablePagePath, recommendedToCreate } from "#/lib/pages/page-helpers";
import {
    type AdminPagePreset,
    type AdminPageSummary,
    PAGE_TABS,
    type PageTab,
    useCreateRecommended,
    usePageCounts,
    usePagePresets,
    usePagesList,
} from "#/lib/queries/pages";
import { routes } from "#/lib/routes";
import { useListSort, useTableView } from "#/lib/table-view";
import { DeletePageDialog, TrashPageDialog } from "#/views/pages/shared/page-dialogs";
import { PageStatus } from "#/views/pages/shared/page-status";
import { usePageActions } from "#/views/pages/shared/use-page-actions";

import { PageBulkActions } from "./bulk-actions";
import { buildPageColumns } from "./columns";
import { RecommendedPagesDialog } from "./recommended-pages-dialog";
import { PageStatusTabs } from "./status-tabs";

const TABLE_ID = "admin.pages.list";
const PAGES_DEFAULT_PINNING = { start: ["select"], end: ["actions"] };
const DEFAULT_VISIBILITY = { published: false };

/** Stable {@link useTableView} options (an inline literal would rebuild every setter each render). */
const TABLE_VIEW_OPTIONS = {
    initial: { limit: 25 },
    extras: {
        q: parseAsString.withDefault(""),
        status: parseAsStringEnum<PageTab>([...PAGE_TABS]).withDefault("all"),
    },
};

const getPageRowId = (row: AdminPageSummary) => String(row.id);

/**
 * Online store → Pages: the merchant's content pages (About, Contact, FAQ, policies, landings). A
 * fill-height list with status tabs and search; rows open the page settings, the ⋯ menu opens the
 * page in the Composer, on the store, duplicates or trashes it. On a template that cannot design
 * pages the list stays manageable but creating is off, with a notice saying why (spec §1.1).
 */
export function PagesList() {
    const t = useTranslations("Pages");
    const locale = useLocale() as Locale;
    const { mainLocale } = useEditingLocale();
    const router = useRouter();
    const tv = useTableView(TABLE_VIEW_OPTIONS);
    const ui = useColumnState({
        id: TABLE_ID,
        defaultColumnVisibility: DEFAULT_VISIBILITY,
        defaultPinning: PAGES_DEFAULT_PINNING,
    });
    const selection = useSelectionState();

    const counts = usePageCounts();
    const presets = usePagePresets();
    const composable = presets.data === undefined ? true : presets.data.length > 0;
    const missingRecommended = presets.data === undefined ? [] : recommendedToCreate(presets.data);

    const { sort, setSort } = useListSort(tv.query.sort, tv.setSort, "admin/pages");

    const list = usePagesList({ query: tv.query, q: tv.q, status: tv.status });
    /** Every row seen so far, so the bulk dialogs can name selected pages that sit on another page. */
    const seen = useRef(new Map<number, AdminPageSummary>());
    const rows = list.data?.data;
    useEffect(() => {
        for (const row of rows ?? []) seen.current.set(row.id, row);
    }, [rows]);
    const pageOf = useCallback((id: number) => seen.current.get(id), []);
    /** A selection never crosses tabs: the actions differ, and a trashed page has no business in All. */
    const setStatus = tv.setStatus;
    const clearSelection = selection.clearSelection;
    const changeTab = useCallback(
        (next: PageTab) => {
            clearSelection();
            setStatus(next);
        },
        [clearSelection, setStatus],
    );
    const actions = usePageActions();
    const recommended = useCreateRecommended();

    const [trashRow, setTrashRow] = useState<AdminPageSummary | null>(null);
    const [deleteRow, setDeleteRow] = useState<AdminPageSummary | null>(null);

    /** The recommended presets, frozen while the preview dialog is open (`null` = closed). */
    const [recommendedPreview, setRecommendedPreview] = useState<readonly AdminPagePreset[] | null>(null);
    const openRecommended = useCallback(
        () => setRecommendedPreview((presets.data ?? []).filter((preset) => preset.recommended)),
        [presets.data],
    );

    const createRecommended = useCallback(
        async (keys: readonly string[]) => {
            const result = await runWithToast(() => recommended.mutateAsync(keys), { error: t("feedback.recommendedFailed") });
            if (result === undefined) return false;
            toast.add({
                title:
                    result.created.length > 0
                        ? t("feedback.recommendedCreated", { count: result.created.length })
                        : t("feedback.recommendedNone"),
                timeout: 3000,
                data: { tone: result.created.length > 0 ? "success" : "info" },
            });
            if (tv.status !== "all" && tv.status !== "draft") changeTab("draft");
            return true;
        },
        [recommended, t, tv.status, changeTab],
    );

    const columns = useMemo(
        () =>
            buildPageColumns({
                locale,
                contentLocale: mainLocale,
                sort,
                onSort: setSort,
                onHideColumn: (columnId) => ui.setColumnVisibility({ ...ui.columnVisibility, [columnId]: false }),
                sortLabels: { asc: t("sort.asc"), desc: t("sort.desc"), hide: t("sort.hide") },
                t: (key, values) => t(key, values),
                composable,
                storeUrl: actions.storeUrl,
                onEditInComposer: (row) => actions.editInComposer(row.id),
                onDuplicate: (row) => void actions.duplicatePage(row.id),
                onTrash: (row) => setTrashRow(row),
                onRestore: (row) => void actions.restorePage(row.id),
                onDelete: (row) => setDeleteRow(row),
            }),
        [locale, mainLocale, sort, setSort, ui, t, composable, actions],
    );

    const columnVisibilityItems = useMemo(
        () => [
            { id: "title", label: t("table.title"), canHide: false },
            { id: "status", label: t("table.status"), canHide: true },
            { id: "updated", label: t("table.updated"), canHide: true },
            { id: "published", label: t("table.published"), canHide: true },
        ],
        [t],
    );

    /** The trash is a place, not a filter: an empty trash reads "Trash is empty", not "no matches". */
    const inTrash = tv.status === "trash";
    const hasActiveFilters = tv.q.length > 0 || (tv.status !== "all" && !inTrash);
    const clearFilters = useCallback(() => tv.resetFilters({ q: "", status: inTrash ? "trash" : "all" }), [tv, inTrash]);

    const meta = list.data?.meta ?? { page: tv.query.page, limit: tv.query.limit, total: 0, lastPage: 1 };
    const renderCard = useCallback(
        (row: Row<AdminPageSummary>) => (
            <PageCard
                page={row.original}
                locale={locale}
                contentLocale={mainLocale}
                storeUrl={row.original.display_status === "published" ? actions.storeUrl(row.original.slug) : null}
                onDesign={composable && row.original.deleted_at === null ? () => actions.editInComposer(row.original.id) : null}
                labels={{ design: t("actions.editInComposer"), view: t("actions.viewOnStore") }}
            />
        ),
        [locale, mainLocale, actions, composable, t],
    );
    const openRow = useCallback(
        (row: AdminPageSummary) => router.push(routes.pages.detail.generate({ id: row.id }) as never),
        [router],
    );

    return (
        <FillPage className="gap-3">
            <PageHeader
                title={t("title")}
                subtitle={t("subtitle")}
                actions={
                    composable && missingRecommended.length > 0 ? (
                        <Button variant="outline" size="sm" onClick={openRecommended} data-testid="pages-create-recommended">
                            <Sparkles aria-hidden="true" />
                            {t("createRecommended")}
                        </Button>
                    ) : undefined
                }
                primaryAction={
                    composable ? (
                        <Button variant="primary" size="sm" render={<Link href={routes.pages.create.generate() as never} />}>
                            <Plus aria-hidden="true" />
                            {t("newPage")}
                        </Button>
                    ) : (
                        // oxlint-disable-next-line raayti/single-primary-action -- the disabled twin of the "New page" link, for templates that cannot be composed
                        <Button variant="primary" size="sm" disabledReason={t("create.errors.notComposable")}>
                            <Plus aria-hidden="true" />
                            {t("newPage")}
                        </Button>
                    )
                }
            />

            {composable ? null : (
                <div
                    role="note"
                    className="flex items-start gap-3 rounded-lg border border-border bg-card px-4 py-3 text-ui"
                    data-testid="pages-not-composable"
                >
                    <Info className="mt-0.5 size-4 shrink-0 text-info" aria-hidden="true" />
                    <div className="flex flex-col gap-0.5">
                        <span className="font-medium">{t("notComposable.title")}</span>
                        <span className="text-muted-foreground">{t("notComposable.body")}</span>
                        <Link
                            href={routes.design.generate() as never}
                            className="self-start font-medium text-link hover:underline"
                        >
                            {t("notComposable.designLink")}
                        </Link>
                    </div>
                </div>
            )}

            <PageStatusTabs value={tv.status} onChange={changeTab} counts={counts.data} locale={locale} />

            <DataTable<AdminPageSummary>
                caption={t("title")}
                data={list.data?.data ?? []}
                columns={columns}
                getRowId={getPageRowId}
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
                isLoading={list.isPending}
                isRefetching={list.isPlaceholderData}
                isError={list.isError}
                onRetry={() => void list.refetch()}
                onClearFilters={clearFilters}
                hasActiveFilters={hasActiveFilters}
                emptyIllustration="pages"
                emptyAllClear={inTrash}
                onRowOpen={openRow}
                bulkActions={(bulk) => (
                    <PageBulkActions
                        selectedIds={bulk.selectedIds}
                        onSelect={selection.setSelected}
                        onClear={bulk.clearSelection}
                        tab={tv.status}
                        pageOf={pageOf}
                    />
                )}
                renderCard={renderCard}
                emptyAction={
                    composable && !inTrash && !hasActiveFilters
                        ? { label: t("newPage"), onClick: () => router.push(routes.pages.create.generate() as never) }
                        : undefined
                }
                emptySecondaryAction={
                    composable && !inTrash && !hasActiveFilters && missingRecommended.length > 0
                        ? { label: t("createRecommended"), onClick: openRecommended }
                        : undefined
                }
                toolbar={
                    <DataGridToolbar
                        q={tv.q}
                        onQChange={tv.setQ}
                        facets={[]}
                        facetValues={{}}
                        onFacetValuesChange={() => undefined}
                        columns={columnVisibilityItems}
                        columnVisibility={ui.columnVisibility}
                        onColumnVisibilityChange={ui.setColumnVisibility}
                        columnOrder={ui.columnOrder}
                        onColumnOrderChange={ui.setColumnOrder}
                        pinnedIds={ui.pinnedIds}
                        onReset={ui.reset}
                        density={ui.density}
                        onDensityChange={ui.setDensity}
                        onRefresh={() => void list.refetch()}
                        labels={buildDataGridToolbarLabels(t, t("search"))}
                    />
                }
                labels={{
                    empty: inTrash
                        ? { title: t("empty.trashTitle"), description: t("empty.trashBody") }
                        : { title: t("empty.title"), description: composable ? t("empty.body") : t("empty.bodyNotComposable") },
                    filtered: { title: t("empty.filteredTitle"), description: t("empty.filteredBody") },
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

            <OverlayTarget target={trashRow} identity={(row) => row.id}>
                {(row, { open }) => (
                    <TrashPageDialog
                        page={row}
                        open={open}
                        onOpenChange={(next) => !next && setTrashRow(null)}
                        onTrash={() => actions.trashPage(row.id)}
                    />
                )}
            </OverlayTarget>
            <OverlayTarget target={deleteRow} identity={(row) => row.id}>
                {(row, { open }) => (
                    <DeletePageDialog
                        page={row}
                        open={open}
                        onOpenChange={(next) => !next && setDeleteRow(null)}
                        onDelete={() => actions.deletePage(row.id)}
                    />
                )}
            </OverlayTarget>
            <OverlayTarget target={recommendedPreview}>
                {(list, { open }) => (
                    <RecommendedPagesDialog
                        presets={list}
                        open={open}
                        onOpenChange={(next) => !next && setRecommendedPreview(null)}
                        onCreate={createRecommended}
                    />
                )}
            </OverlayTarget>
        </FillPage>
    );
}

/** The phone card for one page: title, address, status and the last update, then Design / View. */
const PageCard = memo(function PageCard({
    page,
    locale,
    contentLocale,
    storeUrl,
    onDesign,
    labels,
}: {
    page: AdminPageSummary;
    locale: Locale;
    /** The language titles show in (the shop's main language). */
    contentLocale: string;
    storeUrl: string | null;
    onDesign: (() => void) | null;
    labels: { design: string; view: string };
}) {
    const path = readablePagePath(page.slug);
    return (
        <div className="flex flex-col gap-2">
            <Link prefetch={false} href={routes.pages.detail.generate({ id: page.id }) as never} className="flex flex-col gap-1">
                <span className="truncate font-medium">
                    <bdi>{pageTitle(page.title, contentLocale)}</bdi>
                </span>
                <span className="block truncate text-muted-foreground text-meta">
                    <bdi dir="ltr">{path}</bdi>
                </span>
                <div className="flex items-center justify-between gap-2 text-meta">
                    <PageStatus status={page.display_status} unpublished={page.has_unpublished_changes} />
                    <span className="text-muted-foreground">{formatDate(page.updated_at, locale)}</span>
                </div>
            </Link>
            {onDesign !== null || storeUrl !== null ? (
                <div className="flex flex-wrap gap-2">
                    {onDesign !== null ? (
                        <Button type="button" variant="outline" size="sm" onClick={onDesign}>
                            <Palette className="me-1.5 size-3.5" aria-hidden="true" />
                            {labels.design}
                        </Button>
                    ) : null}
                    {storeUrl !== null ? (
                        <Button
                            variant="ghost"
                            size="sm"
                            render={<Anchor href={storeUrl} target="_blank" rel="noopener noreferrer" />}
                        >
                            <ExternalLink className="me-1.5 size-3.5" aria-hidden="true" />
                            {labels.view}
                        </Button>
                    ) : null}
                </div>
            ) : null}
        </div>
    );
});
