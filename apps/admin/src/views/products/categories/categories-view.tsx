"use client";

import { FillPage, OverlayTarget, useFrozenWhileClosing } from "@raayti/panel-kit";
import { directionFor, type Locale } from "@raayti/shared/i18n";
import { ChevronsDownUp, ChevronsUpDown, LayoutList, Plus, Sparkles, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useState } from "react";

import { useEditingLocale } from "#/components/localized";
import { localizedRowText } from "#/components/localized/translation-rows";
import { PageHeader } from "#/components/PageHeader";
import { SubtitleLoading } from "#/components/subtitle-loading";
import {
    AlertDialog,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "#/components/ui/alert-dialog";
import { BulkSelectionBar } from "#/components/ui/bulk-selection-bar";
import { Button, IconButton } from "#/components/ui/button";
import { Checkbox } from "#/components/ui/checkbox";
import { EmptyState } from "#/components/ui/empty-state";
import { HelperTooltip } from "#/components/ui/helper-tooltip";
import { Skeleton } from "#/components/ui/skeleton";
import { flattenTree, useSortableTree } from "#/components/ui/sortable-tree";
import { toast } from "#/components/ui/toast";
import { formatNumber } from "#/lib/format";
import type { AdminCategory } from "#/lib/types";
import { cn } from "#/lib/utils";

import { notifyMutationError } from "../_shared/taxonomy-mutations";
import { TaxonomyErrorState } from "../_shared/taxonomy-states";
import { WorkbenchAside, workbenchGridClass, workbenchListClass } from "../_shared/workbench-layout";
import { useWorkbenchLoading } from "../_shared/workbench-loading";
import { WorkbenchListHeader } from "../_taxonomy-shared/workbench-list-parts";

import { sumSubtreeProducts } from "./build-tree";
import { type AdminCategoryLike, CategoryInspector } from "./category-inspector";
import { CategoryTree } from "./category-tree";
import {
    useBulkDeleteCategories,
    useCategoriesList,
    useCreateCategory,
    useDeleteCategory,
    usePersistCategoryMove,
    useUpdateCategory,
} from "./queries";
import { MAX_TREE_DEPTH } from "./types";

/**
 * Page entry point. Fetches the category list client-side via React Query, renders a workbench
 * skeleton while the request is in flight and a retry-able error state on failure, then mounts
 * the tree workbench seeded from the loaded rows. The `key` forces a fresh `useSortableTree`
 * seed whenever the row set identity changes (initial load, locale flip refetch).
 */
export function CategoriesView() {
    const { data, isPending, refetch } = useCategoriesList({ limit: 200 });
    if (data === undefined && !isPending) return <TaxonomyErrorState onRetry={() => void refetch()} />;
    return <CategoriesWorkbench key={data?.data.length ?? "loading"} initialRows={data?.data ?? NO_ROWS} isLoading={isPending} />;
}

/** One identity while the list loads, so nothing derived from it reruns. */
const NO_ROWS: AdminCategory[] = [];

interface CategoriesWorkbenchProps {
    /** The first load: the toolbar over loading rows. */
    isLoading: boolean;
    initialRows: AdminCategory[];
}

/** Filter pills above the tree — used as quick visual subsetters, not query parameters. */
type FilterMode = "all" | "topLevel" | "withProducts" | "empty";

/**
 * Top-level client component for the Categories management page. Hosts the tree (right), the
 * inspector (left), the toolbar that filters and bulk-toggles the tree, a bulk-select header
 * with the per-row checkbox column, and the dnd-kit controller that wires drag events into
 * the tree state.
 *
 * Persistence model:
 *
 *   - Tree edits go through `useSortableTree` for immediate UI feedback, then fire the
 *     matching mutation hook in `./queries.ts`. The mutations invalidate the React Query
 *     cache used by `useCategoriesList`; the tree's local state remains the source of truth
 *     for the rendered list (the SSR seed bypasses the query cache on first render).
 *   - Drag and keyboard moves persist one `POST categories/reorder` (the moved row's new
 *     sibling list); a failed write rolls the tree back.
 *   - The parent {@link CategoriesView} hands us the React Query-loaded rows as the tree's
 *     initial state; mutations invalidate the list cache so a later refetch re-seeds the tree.
 */
function CategoriesWorkbench({ initialRows, isLoading }: CategoriesWorkbenchProps) {
    const editingLocale = useEditingLocale().editingLocale as Locale;
    const t = useTranslations("Categories");
    const tCommon = useTranslations("Common");
    const tBulk = useTranslations("Categories.bulk");
    const locale = useLocale() as Locale;

    const persistMove = usePersistCategoryMove();
    const tree = useSortableTree<AdminCategory>({
        initialRows,
        direction: directionFor(locale),
        maxDepth: MAX_TREE_DEPTH,
        onMove: (request) =>
            persistMove.mutateAsync(request).catch((error: unknown) => {
                toast.add({ title: t("moveFailed"), timeout: 5000, data: { tone: "error" } });
                throw error;
            }),
    });
    const [search, setSearch] = useState("");
    const [filter, setFilter] = useState<FilterMode>("all");
    const [selectedId, setSelectedId] = useState<number | null>(null);
    const [checkedIds, setCheckedIds] = useState<Set<number>>(() => new Set());
    const [draft, setDraft] = useState<AdminCategoryLike | null>(null);
    const [pendingDeleteId, setPendingDeleteId] = useState<number | null>(null);
    const [pendingBulkDelete, setPendingBulkDelete] = useState(false);

    const createMutation = useCreateCategory();
    const updateMutation = useUpdateCategory();
    const deleteMutation = useDeleteCategory();
    const bulkDeleteMutation = useBulkDeleteCategories();
    const deleting = deleteMutation.isPending || bulkDeleteMutation.isPending;

    const selected = useMemo<AdminCategoryLike | null>(
        () => (selectedId === null ? null : (tree.rows.find((r) => r.id === selectedId) ?? null)),
        [selectedId, tree.rows],
    );

    /**
     * Sync the inspector draft with the selected row. Edits propagate locally until the user
     * hits Save — at which point we commit to `tree.upsert` and the draft re-syncs from the
     * fresh source-of-truth row.
     *
     * While a delete is in flight the row is only hidden optimistically, so the draft stays put: a
     * failed delete restores the row, and the inspector must not close under the operator.
     */
    useEffect(() => {
        if (selected === null) {
            if (deleting) return;
            setDraft((current) => (current !== null && current.id < 0 ? current : null));
            return;
        }
        setDraft({ ...selected, description: selected.description ?? { fa: "", en: "" } });
    }, [deleting, selected]);

    const stats = useMemo(() => computeStats(tree.rows), [tree.rows]);
    const subtreeProducts = useMemo(() => sumSubtreeProducts(tree.rows), [tree.rows]);

    const filteredFlatRows = useMemo(() => {
        if (search.length === 0 && filter === "all") {
            return tree.flatRowsForDrag;
        }
        /**
         * Filtering is computed against the *full* tree (not the post-collapse one), so a
         * search match always shows the matching row even if its parent was collapsed. We
         * recompute the flat list with all parents of matches expanded and everyone else as
         * they were.
         */
        const term = search.trim().toLowerCase();
        const allFlat = flattenTree(tree.rows, null);
        const matches = new Set<number>();
        const parents = new Map<number, number | null>();
        for (const row of allFlat) parents.set(row.item.id, row.item.parentId);
        for (const row of allFlat) {
            const matchesFilter =
                filter === "all"
                    ? true
                    : filter === "topLevel"
                      ? row.depth === 0
                      : filter === "withProducts"
                        ? row.item.productCount > 0
                        : row.item.productCount === 0 && !row.hasChildren;
            if (!matchesFilter) continue;
            if (term.length > 0) {
                const haystack = `${row.item.name[editingLocale] ?? ""} ${row.item.slug[editingLocale] ?? ""}`.toLowerCase();
                if (!haystack.includes(term)) continue;
            }
            matches.add(row.item.id);
            /** Walk up so the match remains visible inside its breadcrumb. */
            let parentId = parents.get(row.item.id);
            while (parentId !== undefined && parentId !== null) {
                matches.add(parentId);
                parentId = parents.get(parentId);
            }
        }
        return allFlat.filter((row) => matches.has(row.item.id));
    }, [tree.rows, tree.flatRowsForDrag, search, filter, editingLocale]);

    const visibleIds = useMemo(() => filteredFlatRows.map((row) => row.item.id), [filteredFlatRows]);

    const handleSelect = useCallback((id: number) => setSelectedId(id), []);

    /**
     * Selection follows drag: starting a drag on row X should make X the inspector's focus,
     * the same as clicking on it. Without this, dragging row B while row A was selected
     * leaves the inspector showing A — a confusing state where the visible card and the
     * row in motion are different.
     */
    const handleDragStart = useCallback(
        (event: Parameters<typeof tree.onDragStart>[0]) => {
            const id = Number(event.active.id);
            if (Number.isFinite(id)) setSelectedId(id);
            tree.onDragStart(event);
        },
        [tree.onDragStart],
    );

    const handleAddChild = useCallback((parentId: number | null) => {
        setSelectedId(null);
        const sentinelId = -Date.now();
        setDraft({
            id: sentinelId,
            parentId,
            name: { fa: "", en: "" },
            slug: { fa: "", en: "" },
            productCount: 0,
            imageMediaId: null,
            imageUrl: null,
            icon: null,
            description: { fa: "", en: "" },
        });
    }, []);

    const handleSave = useCallback(
        (next: AdminCategoryLike) => {
            const isNew = next.id < 0;
            const name = next.name[editingLocale] ?? "";
            const slug = next.slug[editingLocale] ?? "";
            const description = next.description?.[editingLocale] ?? null;
            if (isNew) {
                createMutation.mutate(
                    {
                        name,
                        slug: slug.length > 0 ? slug : null,
                        description,
                        parentId: next.parentId,
                        imageMediaId: next.imageMediaId,
                        icon: next.icon ?? null,
                    },
                    {
                        onError: (error) => notifyMutationError(error, tCommon("saveFailed")),
                        onSuccess: (envelope) => {
                            const created: AdminCategoryLike = {
                                ...next,
                                id: envelope.data.id,
                                parentId: envelope.data.parent_id ?? null,
                                name: localizedRowText(envelope.data, "name", envelope.data.name),
                                slug: localizedRowText(envelope.data, "slug", envelope.data.slug),
                                imageMediaId: envelope.data.image_media_id ?? null,
                                imageUrl: envelope.data.image_url ?? null,
                                icon: envelope.data.icon ?? null,
                            };
                            tree.upsert(created);
                            setSelectedId(created.id);
                            setDraft(created);
                        },
                    },
                );
                return;
            }
            /** Optimistic local upsert; on error roll back to the previous row. */
            const previous = tree.rows.find((r) => r.id === next.id);
            tree.upsert(next);
            setSelectedId(next.id);
            setDraft(next);
            updateMutation.mutate(
                {
                    id: next.id,
                    name,
                    slug,
                    description,
                    parentId: next.parentId,
                    imageMediaId: next.imageMediaId,
                    icon: next.icon,
                },
                {
                    onError: (error) => {
                        if (previous !== undefined) tree.upsert(previous);
                        notifyMutationError(error, tCommon("saveFailed"));
                    },
                },
            );
        },
        [createMutation, tree, updateMutation, tCommon, editingLocale],
    );

    const handleDelete = useCallback((id: number) => {
        setPendingDeleteId(id);
    }, []);

    const confirmDelete = useCallback(() => {
        if (pendingDeleteId === null) return;
        const id = pendingDeleteId;
        const snapshot = tree.rows;
        /** Optimistic remove from local tree; restore on failure. */
        tree.remove(id);
        deleteMutation.mutate(
            { id },
            {
                onError: (error) => {
                    tree.setRows(snapshot);
                    notifyMutationError(error, tCommon("deleteFailed"));
                },
                onSettled: () => setPendingDeleteId(null),
                onSuccess: () => {
                    if (selectedId === id) {
                        setSelectedId(null);
                        setDraft(null);
                    }
                    setCheckedIds((current) => {
                        if (!current.has(id)) return current;
                        const next = new Set(current);
                        next.delete(id);
                        return next;
                    });
                },
            },
        );
    }, [deleteMutation, pendingDeleteId, selectedId, tree, tCommon]);

    const handleToggleChecked = useCallback((id: number) => {
        setCheckedIds((current) => {
            const next = new Set(current);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }, []);

    const handleToggleAllChecked = useCallback(() => {
        setCheckedIds((current) => {
            const allChecked = visibleIds.length > 0 && visibleIds.every((id) => current.has(id));
            if (allChecked) {
                const next = new Set(current);
                for (const id of visibleIds) next.delete(id);
                return next;
            }
            const next = new Set(current);
            for (const id of visibleIds) next.add(id);
            return next;
        });
    }, [visibleIds]);

    const handleClearChecked = useCallback(() => setCheckedIds(new Set()), []);

    const handleBulkDelete = useCallback(() => {
        if (checkedIds.size === 0) return;
        setPendingBulkDelete(true);
    }, [checkedIds.size]);

    const confirmBulkDelete = useCallback(() => {
        const ids = [...checkedIds];
        if (ids.length === 0) {
            setPendingBulkDelete(false);
            return;
        }
        const snapshot = tree.rows;
        tree.setRows(snapshot.filter((row) => !ids.includes(row.id)));
        bulkDeleteMutation.mutate(
            { ids },
            {
                onError: (error) => {
                    tree.setRows(snapshot);
                    notifyMutationError(error, tCommon("deleteFailed"));
                },
                onSettled: () => setPendingBulkDelete(false),
                onSuccess: () => {
                    if (selectedId !== null && ids.includes(selectedId)) {
                        setSelectedId(null);
                        setDraft(null);
                    }
                    setCheckedIds(new Set());
                },
            },
        );
    }, [bulkDeleteMutation, checkedIds, selectedId, tree, tCommon]);

    const handleClose = useCallback(() => {
        setSelectedId(null);
        setDraft(null);
    }, []);

    const allVisibleChecked = visibleIds.length > 0 && visibleIds.every((id) => checkedIds.has(id));

    const { rows: loadingRows } = useWorkbenchLoading(isLoading, search.length > 0 || filter !== "all", filteredFlatRows.length);

    return (
        <FillPage className="gap-3">
            <PageHeader
                title={t("title")}
                subtitle={
                    isLoading ? (
                        <SubtitleLoading
                            label={tCommon("loading")}
                            sample={t("subtitleStats", {
                                total: formatNumber(100, locale),
                                topLevel: formatNumber(100, locale),
                                products: formatNumber(100, locale),
                            })}
                        />
                    ) : (
                        t("subtitleStats", {
                            total: formatNumber(stats.total, locale),
                            topLevel: formatNumber(stats.topLevel, locale),
                            products: formatNumber(stats.totalProducts, locale),
                        })
                    )
                }
                help={<CategoriesHelp />}
                primaryAction={
                    /** Swaps with the inspector commit instead of stacking two primaries (design-system spec §5.1 (4)). */
                    <Button
                        variant={draft === null ? "primary" : "outline"}
                        size="sm"
                        type="button"
                        onClick={() => handleAddChild(null)}
                    >
                        <Plus aria-hidden="true" />
                        {t("addCategory")}
                    </Button>
                }
            />

            <div className={workbenchGridClass}>
                <WorkbenchAside idle={draft === null} focusKey={draft?.id ?? null}>
                    <CategoryInspector
                        rows={tree.rows as AdminCategoryLike[]}
                        selected={selected}
                        draft={draft}
                        locale={locale}
                        onDraftChange={setDraft}
                        onCreateNew={handleAddChild}
                        onSave={handleSave}
                        onDelete={handleDelete}
                        onClose={handleClose}
                    />
                </WorkbenchAside>

                <div className={cn(workbenchListClass, "gap-0 p-0")}>
                    <Toolbar
                        search={search}
                        onSearchChange={setSearch}
                        filter={filter}
                        onFilterChange={setFilter}
                        onExpandAll={tree.expandAll}
                        onCollapseAll={tree.collapseAll}
                        stats={isLoading ? undefined : stats}
                        locale={locale}
                    />

                    <BulkSelectionBar
                        count={checkedIds.size}
                        locale={locale}
                        labels={{
                            selected: tBulk("selected", { count: checkedIds.size }),
                            cancel: tBulk("clear"),
                            delete: tBulk("delete"),
                        }}
                        onCancel={handleClearChecked}
                        onDelete={handleBulkDelete}
                    />

                    {(isLoading ? loadingRows : filteredFlatRows.length) > 0 && (
                        <TreeSelectionHeader
                            allChecked={allVisibleChecked}
                            visibleCount={isLoading ? loadingRows : filteredFlatRows.length}
                            locale={locale}
                            onToggleAll={handleToggleAllChecked}
                        />
                    )}

                    {/**
                     * Native browser scroll so wheel + auto-scroll work during a drag. The
                     * Base UI {@link ScrollArea} swallows the wheel during dnd-kit's pointer
                     * capture, making mid-drag scrolling effectively impossible.
                     */}
                    <div
                        className={cn(
                            "custom-scrollbar max-h-[calc(100dvh-280px)] min-h-[420px] overflow-y-auto px-2 py-1",
                            /** On the fill page the tree takes the card's remaining height (two columns) or the page scrolls (stacked). */
                            "in-fill-page:max-h-none xl:fill-page:min-h-0 xl:fill-page:flex-1",
                        )}
                    >
                        {isLoading ? (
                            <TreeLoadingRows count={loadingRows} />
                        ) : filteredFlatRows.length === 0 ? (
                            <EmptyTreeState hasSearch={search.length > 0} onClear={() => setSearch("")} />
                        ) : (
                            <CategoryTree
                                tree={{ ...tree, flatRowsForDrag: filteredFlatRows, onDragStart: handleDragStart }}
                                subtreeProducts={subtreeProducts}
                                selectedId={selectedId}
                                checkedIds={checkedIds}
                                locale={locale}
                                onSelect={handleSelect}
                                onToggleExpand={tree.toggleExpand}
                                onAddChild={handleAddChild}
                                onEdit={handleSelect}
                                onDelete={handleDelete}
                                onToggleChecked={handleToggleChecked}
                            />
                        )}
                    </div>

                    <KeyboardHints />
                </div>
            </div>

            <OverlayTarget target={pendingDeleteId}>
                {(id, { open }) => (
                    <DeleteOneDialog
                        open={open}
                        row={tree.rows.find((row) => row.id === id) ?? null}
                        pending={deleteMutation.isPending}
                        onCancel={() => setPendingDeleteId(null)}
                        onConfirm={confirmDelete}
                    />
                )}
            </OverlayTarget>
            <DeleteBulkDialog
                count={checkedIds.size}
                open={pendingBulkDelete}
                pending={bulkDeleteMutation.isPending}
                locale={locale}
                onCancel={() => setPendingBulkDelete(false)}
                onConfirm={confirmBulkDelete}
            />
        </FillPage>
    );
}

interface ToolbarProps {
    search: string;
    onSearchChange: (value: string) => void;
    filter: FilterMode;
    onFilterChange: (value: FilterMode) => void;
    onExpandAll: () => void;
    onCollapseAll: () => void;
    stats: TreeStats | undefined;
    locale: Locale;
}

function Toolbar({ search, onSearchChange, filter, onFilterChange, onExpandAll, onCollapseAll, stats, locale }: ToolbarProps) {
    const t = useTranslations("Categories.toolbar");
    const filters: { key: FilterMode; label: string; count: number | undefined }[] = [
        { key: "all", label: t("filters.all"), count: stats?.total },
        { key: "topLevel", label: t("filters.topLevel"), count: stats?.topLevel },
        { key: "withProducts", label: t("filters.withProducts"), count: stats?.withProducts },
        { key: "empty", label: t("filters.empty"), count: stats?.empty },
    ];

    return (
        <WorkbenchListHeader
            tabs={filters}
            filter={filter}
            onFilterChange={onFilterChange}
            filtersLabel={t("filtersLabel")}
            locale={locale}
            search={search}
            onSearchChange={onSearchChange}
            searchPlaceholder={t("searchPlaceholder")}
            clearSearchLabel={t("clearSearch")}
            trailing={
                <div className="flex shrink-0 items-center gap-0.5">
                    <IconButton type="button" size="sm" onClick={onExpandAll} aria-label={t("expandAll")}>
                        <ChevronsUpDown aria-hidden="true" />
                    </IconButton>
                    <IconButton type="button" size="sm" onClick={onCollapseAll} aria-label={t("collapseAll")}>
                        <ChevronsDownUp aria-hidden="true" />
                    </IconButton>
                </div>
            }
        />
    );
}

/** The tree's first load: rows of the real height, checkbox and name in place. */
function TreeLoadingRows({ count }: { count: number }) {
    return (
        <div aria-busy="true">
            {Array.from({ length: Math.min(count, 24) }, (_, row) => (
                // oxlint-disable-next-line react/no-array-index-key -- deterministic skeleton order
                <div key={row} aria-hidden="true" className="flex h-10 items-center gap-3 ps-2">
                    <Skeleton className="size-4 rounded-sm" />
                    <Skeleton className={cn("h-3", row % 3 === 0 ? "w-40" : "w-28")} />
                </div>
            ))}
        </div>
    );
}

interface TreeSelectionHeaderProps {
    allChecked: boolean;
    visibleCount: number;
    locale: Locale;
    onToggleAll: () => void;
}

/**
 * Tiny header bar above the tree carrying the "select all visible" checkbox + a row count.
 * Visually anchors the per-row checkbox column without redesigning the tree as a table.
 */
function TreeSelectionHeader({ allChecked, visibleCount, locale, onToggleAll }: TreeSelectionHeaderProps) {
    const t = useTranslations("Categories");
    return (
        <div className="flex h-8 shrink-0 items-center gap-2 border-border border-b ps-4 pe-3 text-meta text-muted-foreground">
            <Checkbox aria-label={t("selectAllVisible")} checked={allChecked} onCheckedChange={onToggleAll} />
            <span className="min-w-0 flex-1 truncate font-medium">{t("selectAllVisible")}</span>
            <span className="text-micro text-muted-foreground tabular-nums">{formatNumber(visibleCount, locale)}</span>
        </div>
    );
}

/**
 * Mounted through `OverlayTarget` on the pending id, not the row: the row disappears from the list the
 * moment the optimistic delete starts, and the dialog must stay up (showing its pending label) until the
 * request settles. `row` is frozen to the last one seen so the description never blanks mid-request;
 * `OverlayTarget` keeps the whole dialog filled through its exit.
 */
interface DeleteOneDialogProps {
    open: boolean;
    row: AdminCategoryLike | null;
    pending: boolean;
    onCancel: () => void;
    onConfirm: () => void;
}

function DeleteOneDialog({ open, row: liveRow, pending, onCancel, onConfirm }: DeleteOneDialogProps) {
    const editingLocale = useEditingLocale().editingLocale as Locale;
    const t = useTranslations("Categories.deleteDialog");
    const row = useFrozenWhileClosing(liveRow, liveRow !== null);
    return (
        <AlertDialog open={open} onOpenChange={(next) => (!next ? onCancel() : undefined)}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{t("title")}</AlertDialogTitle>
                    <AlertDialogDescription>
                        {row !== null && t("description", { name: row.name[editingLocale] || t("untitled") })}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <Button type="button" variant="outline" onClick={onCancel} disabled={pending}>
                        {t("cancel")}
                    </Button>
                    <Button type="button" variant="destructive" onClick={onConfirm} disabled={pending}>
                        <Trash2 className="size-4" aria-hidden="true" />
                        {pending ? t("pending") : t("confirm")}
                    </Button>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}

interface DeleteBulkDialogProps {
    count: number;
    open: boolean;
    pending: boolean;
    locale: Locale;
    onCancel: () => void;
    onConfirm: () => void;
}

function DeleteBulkDialog({ count, open, pending, locale, onCancel, onConfirm }: DeleteBulkDialogProps) {
    const t = useTranslations("Categories.bulkDeleteDialog");
    return (
        <AlertDialog open={open} onOpenChange={(next) => (!next ? onCancel() : undefined)}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{t("title", { count: formatNumber(count, locale) })}</AlertDialogTitle>
                    <AlertDialogDescription>{t("description")}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <Button type="button" variant="outline" onClick={onCancel} disabled={pending}>
                        {t("cancel")}
                    </Button>
                    <Button type="button" variant="destructive" onClick={onConfirm} disabled={pending}>
                        <Trash2 className="size-4" aria-hidden="true" />
                        {pending ? t("pending") : t("confirm")}
                    </Button>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}

interface EmptyTreeStateProps {
    hasSearch: boolean;
    onClear: () => void;
}

/** One-line empty state (spec §6.6) — no CTA: the header's "Add category" is the action. */
function EmptyTreeState({ hasSearch, onClear }: EmptyTreeStateProps) {
    const tShared = useTranslations("EmptyState");
    const t = useTranslations("Categories.emptyTree");
    const copy = hasSearch ? "noResults" : "empty";
    return (
        <EmptyState
            size="page"
            intent={hasSearch ? "no-results" : "first-use"}
            illustration="categories"
            action={hasSearch ? { label: tShared("clearSearch"), onClick: onClear } : undefined}
            title={t(`${copy}.title`)}
            description={t(`${copy}.description`)}
            className="h-full min-h-60"
        />
    );
}

function KeyboardHints() {
    const t = useTranslations("Categories.hints");
    return (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-border border-t px-4 py-2 text-muted-foreground text-meta">
            <span className="inline-flex items-center gap-1">
                <Sparkles className="size-3" aria-hidden="true" />
                {t("dragRoot")}
            </span>
            <span className="inline-flex items-center gap-1">
                <LayoutList className="size-3" aria-hidden="true" />
                {t("dragIndent")}
            </span>
        </div>
    );
}

interface TreeStats {
    total: number;
    topLevel: number;
    withProducts: number;
    empty: number;
    totalProducts: number;
}

function computeStats(rows: AdminCategory[]): TreeStats {
    let total = 0;
    let topLevel = 0;
    let withProducts = 0;
    let empty = 0;
    let totalProducts = 0;
    const childrenById = new Map<number, number>();
    for (const row of rows) {
        if (row.parentId !== null) {
            childrenById.set(row.parentId, (childrenById.get(row.parentId) ?? 0) + 1);
        }
    }
    for (const row of rows) {
        total += 1;
        totalProducts += row.productCount;
        if (row.parentId === null) topLevel += 1;
        if (row.productCount > 0) withProducts += 1;
        if (row.productCount === 0 && (childrenById.get(row.id) ?? 0) === 0) empty += 1;
    }
    return { total, topLevel, withProducts, empty, totalProducts };
}

/** The page's how-to (what used to fill the idle inspector), one click away beside the title. */
function CategoriesHelp() {
    const t = useTranslations("Categories.inspector.empty");
    return (
        <HelperTooltip side="bottom">
            <span className="flex flex-col gap-1.5">
                <span>{t("subtitle")}</span>
                <span>{t("tip1")}</span>
                <span>{t("tip2")}</span>
                <span>{t("tip3")}</span>
            </span>
        </HelperTooltip>
    );
}
