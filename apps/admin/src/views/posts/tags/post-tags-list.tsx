"use client";

import { FillPage, OverlayTarget } from "@raayti/panel-kit";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { parseAsString } from "nuqs";
import { memo, useCallback, useMemo, useState } from "react";

import { displayLocalized, useEditingLocale } from "#/components/localized";
import { PageHeader } from "#/components/PageHeader";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button } from "#/components/ui/button";
import {
    buildDataGridToolbarLabels,
    DataGridToolbar,
    DataTable,
    type FacetedFilterDef,
    type Row,
    useColumnState,
    useSelectionState,
} from "#/components/ui/data-grid";
import { toast } from "#/components/ui/toast";
import { Trash2 } from "#/icons";
import { apiErrorMessage } from "#/lib/api-errors";
import { formatDate, formatNumber } from "#/lib/format";
import { type AdminPostTag, useDeletePostTags, usePostTagsList } from "#/lib/queries/post-taxonomy";
import { useListSort, useTableView } from "#/lib/table-view";

import { buildPostTagColumns } from "./columns";
import { MergeTagDialog } from "./merge-tag-dialog";
import { postTagSheet } from "./tag-sheet-definition";

const TABLE_ID = "admin.posts.tags";
const DEFAULT_PINNING = { start: ["select"], end: ["actions"] };

/** Stable {@link useTableView} options (an inline literal would rebuild every setter each render). */
const TABLE_VIEW_OPTIONS = { initial: { limit: 25 }, extras: { q: parseAsString.withDefault("") } };

const getRowId = (row: AdminPostTag) => String(row.id);

/** The tags list filters by search only. */
const NO_FACETS: FacetedFilterDef[] = [];
const NO_FACET_VALUES: Record<string, string[]> = {};
const ignoreFacets = () => undefined;

/**
 * Blog → Tags «برچسب‌ها» (blog spec §5.5): the shop's post tags in a fill-height list with the
 * Persian-aware search, sortable name / address / post count / updated columns and bulk delete. A
 * row opens the `posts.tag` sheet (name and address); the row menu also merges a tag into another
 * («ادغام با…»: its posts move over and it goes) and deletes it. Tags are made where they are used,
 * in the post editor, so the page has no create action.
 */
export function PostTagsList() {
    const t = useTranslations("PostTags");
    const reasons = useTranslations("Common.reasons");
    const tc = useTranslations("Common");
    const locale = useLocale() as Locale;
    const { mainLocale } = useEditingLocale();
    const tv = useTableView(TABLE_VIEW_OPTIONS);
    const ui = useColumnState({ id: TABLE_ID, defaultPinning: DEFAULT_PINNING });
    const selection = useSelectionState();
    const { sort, setSort } = useListSort(tv.query.sort, tv.setSort, "admin/post_tags");
    const list = usePostTagsList(tv.query, tv.q);
    const remove = useDeletePostTags();
    const openSheet = postTagSheet.useOpen();
    const [merging, setMerging] = useState<AdminPostTag | null>(null);
    const [deleting, setDeleting] = useState<readonly AdminPostTag[] | null>(null);

    const nameOf = useCallback(
        (row: AdminPostTag) => displayLocalized(row.name, mainLocale, mainLocale) || t("untitled"),
        [mainLocale, t],
    );
    postTagSheet.usePublishSequence(useMemo(() => (list.data?.data ?? []).map((row) => ({ id: row.id })), [list.data]));

    const columns = useMemo(
        () =>
            buildPostTagColumns({
                locale,
                nameOf,
                sort,
                onSort: setSort,
                onHideColumn: (columnId) => ui.setColumnVisibility({ ...ui.columnVisibility, [columnId]: false }),
                sortLabels: { asc: t("sort.asc"), desc: t("sort.desc"), hide: t("sort.hide") },
                t: (key, values) => t(key, values),
                onEdit: (row) => openSheet({ id: row.id }),
                onMerge: (row) => setMerging(row),
                onDelete: (row) => setDeleting([row]),
            }),
        [locale, nameOf, sort, setSort, ui, t, openSheet],
    );
    const columnVisibilityItems = useMemo(
        () => [
            { id: "name", label: t("table.name"), canHide: false },
            { id: "slug", label: t("table.slug"), canHide: true },
            { id: "post_count", label: t("table.posts"), canHide: true },
            { id: "updated_at", label: t("table.updated"), canHide: true },
        ],
        [t],
    );

    const rows = list.data?.data ?? [];
    const meta = list.data?.meta ?? { page: tv.query.page, limit: tv.query.limit, total: 0, lastPage: 1 };
    const hasActiveFilters = tv.q.length > 0;
    const renderCard = useCallback(
        (row: Row<AdminPostTag>) => <TagCard tag={row.original} name={nameOf(row.original)} locale={locale} />,
        [nameOf, locale],
    );

    const confirmDelete = (targets: readonly AdminPostTag[]) =>
        remove.mutateAsync(targets.map((row) => row.id)).then(
            () => {
                selection.clearSelection();
                toast.add({
                    title: t("delete.done", { count: targets.length, formatted: formatNumber(targets.length, locale) }),
                    timeout: 3000,
                    data: { tone: "success" },
                });
            },
            (error: unknown) =>
                toast.add({ title: apiErrorMessage(error) ?? tc("deleteFailed"), timeout: 5000, data: { tone: "error" } }),
        );

    return (
        <FillPage className="gap-3">
            <PageHeader title={t("title")} subtitle={t("subtitle")} />

            <DataTable<AdminPostTag>
                caption={t("title")}
                data={rows}
                columns={columns}
                getRowId={getRowId}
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
                onClearFilters={() => tv.resetFilters({ q: "" })}
                hasActiveFilters={hasActiveFilters}
                emptyIllustration="posts"
                onRowOpen={(row) => openSheet({ id: row.id })}
                bulkActions={(bulk) => {
                    const chosen = rows.filter((row) => bulk.selectedIds.has(String(row.id)));
                    return (
                        <Button
                            type="button"
                            size="sm"
                            tone="danger"
                            disabledReason={chosen.length === 0 ? reasons("selectOne") : undefined}
                            onClick={() => setDeleting(chosen)}
                        >
                            <Trash2 aria-hidden="true" />
                            {t("bulk.delete")}
                        </Button>
                    );
                }}
                renderCard={renderCard}
                toolbar={
                    <DataGridToolbar
                        q={tv.q}
                        onQChange={tv.setQ}
                        facets={NO_FACETS}
                        facetValues={NO_FACET_VALUES}
                        onFacetValuesChange={ignoreFacets}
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
                    empty: { title: t("empty.title"), description: t("empty.body") },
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

            <OverlayTarget target={deleting} identity={(targets) => targets.map((row) => row.id).join(",")}>
                {(targets, { open }) => (
                    <ConfirmDialog
                        open={open}
                        onOpenChange={(next) => !next && setDeleting(null)}
                        title={
                            targets.length === 1
                                ? t("delete.title", { name: nameOf(targets[0] as AdminPostTag) })
                                : t("delete.titleMany", { count: formatNumber(targets.length, locale) })
                        }
                        description={t("delete.body")}
                        confirmLabel={t("delete.confirm")}
                        cancelLabel={tc("cancel")}
                        tone="danger"
                        onConfirm={() => confirmDelete(targets)}
                    />
                )}
            </OverlayTarget>
            <OverlayTarget target={merging} identity={(row) => row.id}>
                {(row, { open }) => <MergeTagDialog open={open} tag={row} onClose={() => setMerging(null)} />}
            </OverlayTarget>
            <postTagSheet.Host />
        </FillPage>
    );
}

/** The phone card for one tag: name, address, post count and the last change. */
const TagCard = memo(function TagCard({ tag, name, locale }: { tag: AdminPostTag; name: string; locale: Locale }) {
    const t = useTranslations("PostTags");
    return (
        <div className="flex min-w-0 flex-col gap-1">
            <span className="truncate font-medium">
                <bdi>{name}</bdi>
            </span>
            <bdi dir="ltr" className="block truncate text-muted-foreground text-meta">
                {tag.slug}
            </bdi>
            <div className="flex items-center justify-between gap-2 text-meta text-muted-foreground">
                <span>{t("postCount", { count: formatNumber(tag.post_count, locale) })}</span>
                <span>{formatDate(tag.updated_at, locale)}</span>
            </div>
        </div>
    );
});
