"use client";

import { FillPage, fillGrowClass, fillScrollClass, OverlayTarget } from "@raayti/panel-kit";
import { directionFor, type Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { displayLocalized, useEditingLocale } from "#/components/localized";
import { PageHeader } from "#/components/PageHeader";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button, IconButton } from "#/components/ui/button";
import { DataGridCellCount, DataGridCellImage } from "#/components/ui/data-grid/cells";
import { EmptyState } from "#/components/ui/empty-state";
import { SearchField } from "#/components/ui/search-field";
import { Skeleton } from "#/components/ui/skeleton";
import { flattenTree, SortableTree, SortableTreeItem, stopTreePointer, useSortableTree } from "#/components/ui/sortable-tree";
import { toast } from "#/components/ui/toast";
import { AlertTriangle, ChevronsDownUp, ChevronsUpDown, FolderTree, Pencil, Plus, Trash2 } from "#/icons";
import { apiErrorMessage } from "#/lib/api-errors";
import { formatNumber } from "#/lib/format";
import {
    type AdminPostCategory,
    useDeletePostCategory,
    usePostCategoriesTree,
    useReorderPostCategories,
} from "#/lib/queries/post-taxonomy";
import { cn } from "#/lib/utils";

import { postCategorySheet } from "./category-sheet-definition";

/** A post category as the tree sees it (`parentId` is the shared tree's field). */
type CategoryNode = AdminPostCategory & { parentId: number | null };

/**
 * Blog → Categories «دسته‌ها» (blog spec §5.4): the post categories as the shared drag-and-drop
 * tree (at most 3 levels and 200 categories; a drop or Alt+Shift + arrows sends one reorder of the
 * new parent's children), with search, expand / collapse all and per row the address, the post
 * count, edit, «زیردسته» and delete. A row opens the `posts.category` sheet; «دستهٔ تازه» opens it
 * empty. Deleting moves the children up a level and takes the category off its posts.
 */
export function PostCategoriesView() {
    const t = useTranslations("PostCategories");
    const tc = useTranslations("Common");
    const locale = useLocale() as Locale;
    const { mainLocale } = useEditingLocale();
    const query = usePostCategoriesTree();
    const reorder = useReorderPostCategories();
    const remove = useDeletePostCategory();
    const openSheet = postCategorySheet.useOpen();
    const [search, setSearch] = useState("");
    const [childOf, setChildOf] = useState<number | null>(null);
    const [deleting, setDeleting] = useState<CategoryNode | null>(null);

    const serverRows = useMemo<CategoryNode[] | undefined>(
        () => query.data?.data.map((row) => ({ ...row, parentId: row.parent_id })),
        [query.data],
    );
    const maxLevels = query.data?.meta.max_depth ?? 3;
    const maxCategories = query.data?.meta.max_categories ?? 200;
    const tree = useSortableTree<CategoryNode>({
        initialRows: [],
        serverRows,
        direction: directionFor(locale),
        maxDepth: maxLevels - 1,
        onMove: (request) =>
            reorder.mutateAsync(request).catch((error: unknown) => {
                toast.add({ title: apiErrorMessage(error) ?? t("moveFailed"), timeout: 5000, data: { tone: "error" } });
                throw error;
            }),
    });

    const nameOf = (row: AdminPostCategory) => displayLocalized(row.name, mainLocale, mainLocale) || t("untitled");
    const term = search.trim().toLowerCase();
    const visibleRows = useMemo(() => {
        if (term === "") return tree.flatRowsForDrag;
        const all = flattenTree(tree.rows, null);
        const keep = new Set<number>();
        for (const row of all) {
            const haystack = `${displayLocalized(row.item.name, mainLocale, mainLocale)} ${row.item.slug}`.toLowerCase();
            if (!haystack.includes(term)) continue;
            keep.add(row.item.id);
            for (const id of row.parentChain) keep.add(id);
        }
        return all.filter((row) => keep.has(row.item.id));
    }, [term, tree.flatRowsForDrag, tree.rows, mainLocale]);

    const total = tree.rows.length;
    const atLimit = total >= maxCategories;
    const create = (parentId: number | null) => {
        setChildOf(parentId);
        openSheet({ id: null });
    };

    return (
        <FillPage className="gap-3">
            <PageHeader
                title={t("title")}
                subtitle={t("subtitle", { count: formatNumber(total, locale), max: formatNumber(maxLevels, locale) })}
                primaryAction={
                    <Button
                        variant="primary"
                        size="sm"
                        type="button"
                        disabledReason={atLimit ? t("limit") : undefined}
                        onClick={() => create(null)}
                    >
                        <Plus aria-hidden="true" />
                        {t("new")}
                    </Button>
                }
            />

            <div className={cn("flex min-w-0 flex-col rounded-lg border border-border bg-card", fillGrowClass)}>
                <div className="flex items-center gap-2 border-border border-b p-3">
                    <SearchField
                        value={search}
                        onValueChange={setSearch}
                        debounceMs={0}
                        placeholder={t("search")}
                        clearLabel={t("clearSearch")}
                        className="min-w-0 flex-1"
                    />
                    <IconButton type="button" size="sm" onClick={tree.expandAll} aria-label={t("expandAll")}>
                        <ChevronsUpDown aria-hidden="true" />
                    </IconButton>
                    <IconButton type="button" size="sm" onClick={tree.collapseAll} aria-label={t("collapseAll")}>
                        <ChevronsDownUp aria-hidden="true" />
                    </IconButton>
                </div>
                {atLimit ? (
                    <p className="border-border border-b px-4 py-2 text-muted-foreground text-meta">{t("limit")}</p>
                ) : null}

                <div className={cn("custom-scrollbar relative min-h-[420px] overflow-y-auto px-2 py-1", fillScrollClass)}>
                    {query.isPending ? (
                        <TreeSkeleton />
                    ) : query.isError ? (
                        <EmptyState
                            size="page"
                            icon={AlertTriangle}
                            title={tc("errorLoading")}
                            action={{ label: tc("retry"), onClick: () => void query.refetch() }}
                            className="h-full min-h-60"
                        />
                    ) : visibleRows.length === 0 ? (
                        <EmptyState
                            size="page"
                            intent={term === "" ? "first-use" : "no-results"}
                            illustration="categories"
                            title={term === "" ? t("empty.title") : t("empty.noResultsTitle")}
                            description={term === "" ? t("empty.body") : t("empty.noResultsBody")}
                            action={
                                term === ""
                                    ? { label: t("new"), onClick: () => create(null) }
                                    : { label: t("clearSearch"), onClick: () => setSearch("") }
                            }
                            className="h-full min-h-60"
                        />
                    ) : (
                        <SortableTree<CategoryNode>
                            tree={{ ...tree, flatRowsForDrag: visibleRows }}
                            label={t("treeLabel")}
                            nameOf={nameOf}
                            ghostTrailing={(row) => <DataGridCellCount value={row.post_count} locale={locale} />}
                            renderRow={(row, state) => (
                                <SortableTreeItem
                                    key={row.item.id}
                                    row={row}
                                    state={state}
                                    isSelected={false}
                                    onSelect={(id) => openSheet({ id })}
                                    onToggleExpand={tree.toggleExpand}
                                    onMove={tree.moveByKeyboard}
                                >
                                    <DataGridCellImage src={row.item.cover_url} size={7} fit="cover" icon={FolderTree} />
                                    <div className="flex min-w-0 flex-1 items-center gap-2">
                                        <span
                                            className={cn("truncate text-foreground text-ui", row.depth === 0 && "font-medium")}
                                        >
                                            <bdi>{nameOf(row.item)}</bdi>
                                        </span>
                                        <bdi
                                            dir="ltr"
                                            className="hidden min-w-0 truncate text-muted-foreground text-meta sm:inline"
                                        >
                                            {row.item.slug}
                                        </bdi>
                                    </div>
                                    <div className="flex shrink-0 items-center gap-3">
                                        <span
                                            title={t("postCount", { count: formatNumber(row.item.post_count, locale) })}
                                            className="min-w-6 text-end"
                                        >
                                            <DataGridCellCount value={row.item.post_count} locale={locale} />
                                        </span>
                                        <div
                                            className={cn(
                                                "flex items-center gap-0.5 opacity-0 transition-opacity max-sm:hidden",
                                                "group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100",
                                                state.isActive && "opacity-0",
                                            )}
                                        >
                                            <IconButton
                                                type="button"
                                                size="xs"
                                                className="pointer-coarse:size-8"
                                                aria-label={t("editAria", { name: nameOf(row.item) })}
                                                onPointerDown={stopTreePointer}
                                                onClick={(event) => {
                                                    event.stopPropagation();
                                                    openSheet({ id: row.item.id });
                                                }}
                                            >
                                                <Pencil className="size-3.5" aria-hidden="true" />
                                            </IconButton>
                                            {row.depth + 1 < maxLevels ? (
                                                <IconButton
                                                    type="button"
                                                    size="xs"
                                                    className="pointer-coarse:size-8"
                                                    disabledReason={atLimit ? t("limit") : undefined}
                                                    aria-label={t("addChildAria", { name: nameOf(row.item) })}
                                                    onPointerDown={stopTreePointer}
                                                    onClick={(event) => {
                                                        event.stopPropagation();
                                                        create(row.item.id);
                                                    }}
                                                >
                                                    <Plus className="size-3.5" aria-hidden="true" />
                                                </IconButton>
                                            ) : null}
                                            <IconButton
                                                type="button"
                                                size="xs"
                                                className="pointer-coarse:size-8"
                                                tone="danger"
                                                aria-label={t("deleteAria", { name: nameOf(row.item) })}
                                                onPointerDown={stopTreePointer}
                                                onClick={(event) => {
                                                    event.stopPropagation();
                                                    setDeleting(row.item);
                                                }}
                                            >
                                                <Trash2 className="size-3.5" aria-hidden="true" />
                                            </IconButton>
                                        </div>
                                    </div>
                                </SortableTreeItem>
                            )}
                        />
                    )}
                </div>
                <p className="border-border border-t px-4 py-2 text-muted-foreground text-meta">
                    {t("hint", { levels: formatNumber(maxLevels, locale) })}
                </p>
            </div>

            <OverlayTarget target={deleting} identity={(row) => row.id}>
                {(row, { open }) => (
                    <ConfirmDialog
                        open={open}
                        onOpenChange={(next) => !next && setDeleting(null)}
                        title={t("delete.title", { name: nameOf(row) })}
                        description={
                            row.post_count > 0 || tree.rows.some((candidate) => candidate.parentId === row.id)
                                ? t("delete.body", { posts: formatNumber(row.post_count, locale) })
                                : t("delete.bodyEmpty")
                        }
                        confirmLabel={t("delete.confirm")}
                        cancelLabel={tc("cancel")}
                        tone="danger"
                        onConfirm={() =>
                            remove.mutateAsync(row.id).then(
                                () => toast.add({ title: t("delete.done"), timeout: 3000, data: { tone: "success" } }),
                                (error: unknown) =>
                                    toast.add({
                                        title: apiErrorMessage(error) ?? tc("deleteFailed"),
                                        timeout: 6000,
                                        data: { tone: "error" },
                                    }),
                            )
                        }
                    />
                )}
            </OverlayTarget>

            <postCategorySheet.Host defaultParentId={childOf} />
        </FillPage>
    );
}

function TreeSkeleton() {
    return (
        <div className="flex flex-col gap-1 py-1" aria-hidden="true">
            {Array.from({ length: 6 }, (_, index) => (
                <Skeleton key={index} className="h-11 w-full" />
            ))}
        </div>
    );
}
