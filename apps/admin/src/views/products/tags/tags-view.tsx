"use client";

import { FillPage, OverlayTarget, useFrozenWhileClosing } from "@raayti/panel-kit";
import type { Locale } from "@raayti/shared/i18n";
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
import { Button } from "#/components/ui/button";
import { HelperTooltip } from "#/components/ui/helper-tooltip";
import { Plus, Trash2 } from "#/icons";
import { formatNumber } from "#/lib/format";
import type { AdminTag } from "#/lib/types";

import { notifyMutationError } from "../_shared/taxonomy-mutations";
import { TaxonomyErrorState } from "../_shared/taxonomy-states";
import { WorkbenchAside, workbenchGridClass } from "../_shared/workbench-layout";

import { useBulkDeleteTags, useCreateTag, useDeleteTag, useTagsList, useUpdateTag } from "./queries";
import { type AdminTagDraft, TagInspector } from "./tag-inspector";
import { TagsList } from "./tags-list";

export type TagFilterMode = "all" | "popular" | "unused";
export type TagSortKey = "name" | "slug" | "productCount";

export interface TagsStats {
    total: number;
    popular: number;
    unused: number;
    totalAttachments: number;
}

/**
 * Threshold used by the "popular" filter pill and stats. We treat a tag as popular when it
 * is attached to at least this many products. The number is deliberately conservative —
 * tags in this baseline catalog rarely exceed double-digit attachments, so anything ≥ 5
 * already stands out from the long tail.
 */
const POPULAR_THRESHOLD = 5;

const SORT_COMPARATORS: Record<TagSortKey, (a: AdminTag, b: AdminTag, locale: Locale) => number> = {
    name: (a, b, locale) => (a.name[locale] ?? "").localeCompare(b.name[locale] ?? "", locale),
    slug: (a, b, locale) => (a.slug[locale] ?? "").localeCompare(b.slug[locale] ?? "", "en"),
    productCount: (a, b) => a.productCount - b.productCount,
};

/** One identity while the list loads, so nothing derived from it reruns. */
const NO_ROWS: AdminTag[] = [];

/**
 * Page entry point. Fetches the tag list client-side via React Query. The workbench is
 * there from the start and its list draws loading rows; a failure shows a retry-able error state.
 */
export function TagsView() {
    const { data, isPending, refetch } = useTagsList({ limit: 200 });
    if (data === undefined && !isPending) return <TaxonomyErrorState onRetry={() => void refetch()} />;
    return <TagsWorkbench rows={data?.data ?? NO_ROWS} isLoading={isPending} />;
}

/**
 * Top-level client workbench. Hosts list + inspector, owns selection / draft / filter state,
 * fires the React Query mutations, and shows a confirm dialog for destructive actions. The
 * product counts arrive from the index `used_count` through {@link useTagsList}.
 */
function TagsWorkbench({ rows, isLoading }: { rows: AdminTag[]; isLoading: boolean }) {
    const editingLocale = useEditingLocale().editingLocale as Locale;
    const t = useTranslations("Tags");
    const tCommon = useTranslations("Common");
    const locale = useLocale() as Locale;

    const [search, setSearch] = useState("");
    const [filter, setFilter] = useState<TagFilterMode>("all");
    const [sortKey, setSortKey] = useState<TagSortKey>("name");
    const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
    const [selectedId, setSelectedId] = useState<number | null>(null);
    const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set());
    const [draft, setDraft] = useState<AdminTagDraft | null>(null);
    const [pendingDeleteId, setPendingDeleteId] = useState<number | null>(null);
    const [pendingBulkDelete, setPendingBulkDelete] = useState(false);

    const createMutation = useCreateTag();
    const updateMutation = useUpdateTag();
    const deleteMutation = useDeleteTag();
    const bulkDeleteMutation = useBulkDeleteTags();
    const deleting = deleteMutation.isPending || bulkDeleteMutation.isPending;

    const selected = useMemo<AdminTagDraft | null>(
        () => (selectedId === null ? null : (rows.find((row) => row.id === selectedId) ?? null)),
        [rows, selectedId],
    );

    /**
     * Sync the draft with the selected row. When a row goes away (deleted), drop the draft
     * unless we are editing a brand-new (negative-id) tag.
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

    const stats = useMemo<TagsStats>(() => computeStats(rows), [rows]);
    const visibleRows = useMemo(
        () => filterAndSortRows({ rows, search, filter, sortKey, sortDir, locale: editingLocale }),
        [rows, search, filter, sortKey, sortDir, editingLocale],
    );

    const submitting = createMutation.isPending || updateMutation.isPending;

    const startNew = useCallback(() => {
        setSelectedId(null);
        const sentinelId = -Date.now();
        setDraft({
            id: sentinelId,
            name: { fa: "", en: "" },
            slug: { fa: "", en: "" },
            productCount: 0,
            description: { fa: "", en: "" },
        });
    }, []);

    const handleSelectRow = useCallback((id: number) => setSelectedId(id), []);

    const handleEdit = useCallback((id: number) => setSelectedId(id), []);

    const handleSave = useCallback(
        (next: AdminTagDraft) => {
            const isNew = next.id < 0;
            const description = next.description?.[editingLocale] ?? null;
            if (isNew) {
                createMutation.mutate(
                    {
                        name: next.name[editingLocale] ?? "",
                        slug: next.slug[editingLocale] && next.slug[editingLocale].length > 0 ? next.slug[editingLocale] : null,
                        description,
                    },
                    {
                        onError: (error) => notifyMutationError(error, tCommon("saveFailed")),
                        onSuccess: (envelope) => {
                            const createdId = envelope.data.id;
                            setSelectedId(createdId);
                            setDraft({
                                id: createdId,
                                name: localizedRowText(envelope.data, "name", envelope.data.name),
                                slug: localizedRowText(envelope.data, "slug", envelope.data.slug),
                                productCount: 0,
                                description: next.description,
                            });
                        },
                    },
                );
                return;
            }
            updateMutation.mutate(
                {
                    id: next.id,
                    name: next.name[editingLocale] ?? "",
                    slug: next.slug[editingLocale] ?? "",
                    description,
                },
                { onError: (error) => notifyMutationError(error, tCommon("saveFailed")) },
            );
        },
        [createMutation, updateMutation, tCommon, editingLocale],
    );

    const handleDelete = useCallback((id: number) => {
        setPendingDeleteId(id);
    }, []);

    const confirmDelete = useCallback(() => {
        if (pendingDeleteId === null) return;
        const id = pendingDeleteId;
        deleteMutation.mutate(
            { id },
            {
                onError: (error) => notifyMutationError(error, tCommon("deleteFailed")),
                onSettled: () => setPendingDeleteId(null),
                onSuccess: () => {
                    if (selectedId === id) {
                        setSelectedId(null);
                        setDraft(null);
                    }
                    setSelectedIds((current) => {
                        if (!current.has(id)) return current;
                        const next = new Set(current);
                        next.delete(id);
                        return next;
                    });
                },
            },
        );
    }, [deleteMutation, pendingDeleteId, selectedId, tCommon]);

    const handleToggleSelected = useCallback((id: number) => {
        setSelectedIds((current) => {
            const next = new Set(current);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }, []);

    const handleToggleAllSelected = useCallback(() => {
        setSelectedIds((current) => {
            const allSelected = visibleRows.length > 0 && visibleRows.every((row) => current.has(row.id));
            if (allSelected) {
                const next = new Set(current);
                for (const row of visibleRows) next.delete(row.id);
                return next;
            }
            const next = new Set(current);
            for (const row of visibleRows) next.add(row.id);
            return next;
        });
    }, [visibleRows]);

    const handleClearSelected = useCallback(() => setSelectedIds(new Set()), []);

    const handleBulkDelete = useCallback(() => {
        if (selectedIds.size === 0) return;
        setPendingBulkDelete(true);
    }, [selectedIds.size]);

    const confirmBulkDelete = useCallback(() => {
        const ids = [...selectedIds];
        if (ids.length === 0) {
            setPendingBulkDelete(false);
            return;
        }
        bulkDeleteMutation.mutate(
            { ids },
            {
                onError: (error) => notifyMutationError(error, tCommon("deleteFailed")),
                onSettled: () => setPendingBulkDelete(false),
                onSuccess: () => {
                    if (selectedId !== null && ids.includes(selectedId)) {
                        setSelectedId(null);
                        setDraft(null);
                    }
                    setSelectedIds(new Set());
                },
            },
        );
    }, [bulkDeleteMutation, selectedId, selectedIds, tCommon]);

    const handleSort = useCallback((key: TagSortKey) => {
        setSortKey((currentKey) => {
            if (currentKey === key) {
                setSortDir((currentDir) => (currentDir === "asc" ? "desc" : "asc"));
                return key;
            }
            setSortDir(key === "productCount" ? "desc" : "asc");
            return key;
        });
    }, []);

    const handleCloseInspector = useCallback(() => {
        setSelectedId(null);
        setDraft(null);
    }, []);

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
                                attachments: formatNumber(100, locale),
                                unused: formatNumber(100, locale),
                            })}
                        />
                    ) : (
                        t("subtitleStats", {
                            total: formatNumber(stats.total, locale),
                            attachments: formatNumber(stats.totalAttachments, locale),
                            unused: formatNumber(stats.unused, locale),
                        })
                    )
                }
                help={<TagsHelp />}
                primaryAction={
                    /**
                     * The workbench swaps its primary instead of stacking two (spec §5.1 (4)): "Add tag" is
                     * the primary while the inspector is idle; while it creates or edits, its commit is the
                     * primary and this demotes to an outline.
                     */
                    <Button variant={draft === null ? "primary" : "outline"} size="sm" type="button" onClick={startNew}>
                        <Plus aria-hidden="true" />
                        {t("addTag")}
                    </Button>
                }
            />

            <div className={workbenchGridClass}>
                <WorkbenchAside idle={draft === null} focusKey={draft?.id ?? null}>
                    <TagInspector
                        draft={draft}
                        selected={selected}
                        locale={locale}
                        submitting={submitting}
                        onDraftChange={setDraft}
                        onSave={handleSave}
                        onDelete={handleDelete}
                        onClose={handleCloseInspector}
                    />
                </WorkbenchAside>

                <TagsList
                    isLoading={isLoading}
                    rows={rows}
                    visibleRows={visibleRows}
                    selectedId={selectedId}
                    selectedIds={selectedIds}
                    search={search}
                    filter={filter}
                    sortKey={sortKey}
                    sortDir={sortDir}
                    stats={stats}
                    locale={locale}
                    onSearchChange={setSearch}
                    onFilterChange={setFilter}
                    onSort={handleSort}
                    onSelectRow={handleSelectRow}
                    onToggleSelected={handleToggleSelected}
                    onToggleAllSelected={handleToggleAllSelected}
                    onClearSelected={handleClearSelected}
                    onBulkDelete={handleBulkDelete}
                    onEdit={handleEdit}
                    onDelete={handleDelete}
                />
            </div>

            <OverlayTarget target={pendingDeleteId}>
                {(id, { open }) => (
                    <DeleteOneDialog
                        open={open}
                        row={rows.find((row) => row.id === id) ?? null}
                        pending={deleteMutation.isPending}
                        onCancel={() => setPendingDeleteId(null)}
                        onConfirm={confirmDelete}
                    />
                )}
            </OverlayTarget>
            <DeleteBulkDialog
                count={selectedIds.size}
                open={pendingBulkDelete}
                pending={bulkDeleteMutation.isPending}
                locale={locale}
                onCancel={() => setPendingBulkDelete(false)}
                onConfirm={confirmBulkDelete}
            />
        </FillPage>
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
    row: AdminTag | null;
    pending: boolean;
    onCancel: () => void;
    onConfirm: () => void;
}

function DeleteOneDialog({ open, row: liveRow, pending, onCancel, onConfirm }: DeleteOneDialogProps) {
    const editingLocale = useEditingLocale().editingLocale as Locale;
    const t = useTranslations("Tags.deleteDialog");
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
    const t = useTranslations("Tags.bulkDeleteDialog");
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

function computeStats(rows: AdminTag[]): TagsStats {
    let total = 0;
    let popular = 0;
    let unused = 0;
    let totalAttachments = 0;
    for (const row of rows) {
        total += 1;
        totalAttachments += row.productCount;
        if (row.productCount >= POPULAR_THRESHOLD) popular += 1;
        if (row.productCount === 0) unused += 1;
    }
    return { total, popular, unused, totalAttachments };
}

interface FilterAndSortInput {
    rows: AdminTag[];
    search: string;
    filter: TagFilterMode;
    sortKey: TagSortKey;
    sortDir: "asc" | "desc";
    locale: Locale;
}

function filterAndSortRows({ rows, search, filter, sortKey, sortDir, locale }: FilterAndSortInput): AdminTag[] {
    const term = search.trim().toLowerCase();
    const filtered = rows.filter((row) => {
        if (filter === "popular" && row.productCount < POPULAR_THRESHOLD) return false;
        if (filter === "unused" && row.productCount !== 0) return false;
        if (term.length === 0) return true;
        const name = (row.name[locale] ?? "").toLowerCase();
        const slug = (row.slug[locale] ?? "").toLowerCase();
        return name.includes(term) || slug.includes(term);
    });
    const comparator = SORT_COMPARATORS[sortKey];
    const sorted = [...filtered].sort((a, b) => comparator(a, b, locale));
    return sortDir === "asc" ? sorted : sorted.reverse();
}

/** The page's how-to (what used to fill the idle inspector), one click away beside the title. */
function TagsHelp() {
    const t = useTranslations("Tags.inspector.empty");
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
