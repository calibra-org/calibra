"use client";

import { FillPage, OverlayTarget, useFrozenWhileClosing } from "@raayti/panel-kit";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useState } from "react";

import { useEditingLocale } from "#/components/localized";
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
import { useAttributesList } from "#/lib/queries/attributes";
import type { AdminAttribute } from "#/lib/types";

import { notifyMutationError } from "../_shared/taxonomy-mutations";
import { TaxonomyErrorState } from "../_shared/taxonomy-states";
import { WorkbenchAside, workbenchGridClass } from "../_shared/workbench-layout";

import { type AdminAttributeDraft, AttributeInspector } from "./attribute-inspector";
import { AttributesList } from "./attributes-list";
import { useBulkDeleteAttributes, useCreateAttribute, useDeleteAttribute, useUpdateAttribute } from "./queries";

export type AttributeSortKey = "name" | "slug";

export interface AttributesStats {
    total: number;
}

const SORT_COMPARATORS: Record<AttributeSortKey, (a: AdminAttribute, b: AdminAttribute, locale: Locale) => number> = {
    name: (a, b, locale) => (a.name[locale] ?? "").localeCompare(b.name[locale] ?? "", locale),
    slug: (a, b) => a.code.localeCompare(b.code, "en"),
};

/** One identity while the list loads, so nothing derived from it reruns. */
const NO_ROWS: AdminAttribute[] = [];

/**
 * Page entry point. Fetches the attribute list client-side via React Query. The workbench is
 * there from the start and its list draws loading rows; a failure shows a retry-able error state.
 */
export function AttributesView() {
    const { data, isPending, refetch } = useAttributesList({ limit: 200 });
    if (data === undefined && !isPending) return <TaxonomyErrorState onRetry={() => void refetch()} />;
    return <AttributesWorkbench rows={data ?? NO_ROWS} isLoading={isPending} />;
}

/**
 * Top-level client workbench. Hosts the attribute list + inspector, owns selection / draft /
 * filter state, fires React Query mutations, and shows a confirm dialog for destructive
 * actions. Term counts / names are NOT fetched eagerly — the list lazy-loads a row's terms on
 * expand (see {@link AttributesList}), so the index render is a single request with no fan-out.
 */
function AttributesWorkbench({ rows, isLoading }: { rows: AdminAttribute[]; isLoading: boolean }) {
    const editingLocale = useEditingLocale().editingLocale as Locale;
    const t = useTranslations("Attributes");
    const tCommon = useTranslations("Common");
    const locale = useLocale() as Locale;

    const [search, setSearch] = useState("");
    const [sortKey, setSortKey] = useState<AttributeSortKey>("name");
    const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
    const [selectedId, setSelectedId] = useState<number | null>(null);
    const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set());
    const [draft, setDraft] = useState<AdminAttributeDraft | null>(null);
    const [pendingDeleteId, setPendingDeleteId] = useState<number | null>(null);
    const [pendingBulkDelete, setPendingBulkDelete] = useState(false);

    const createMutation = useCreateAttribute();
    const updateMutation = useUpdateAttribute();
    const deleteMutation = useDeleteAttribute();
    const bulkDeleteMutation = useBulkDeleteAttributes();
    const deleting = deleteMutation.isPending || bulkDeleteMutation.isPending;

    const selected = useMemo<AdminAttributeDraft | null>(() => {
        if (selectedId === null) return null;
        const row = rows.find((r) => r.id === selectedId);
        if (row === undefined) return null;
        return { ...row, nameDraft: row.name };
    }, [rows, selectedId]);

    /**
     * Sync the draft with the selected row, keeping an unsaved new (negative-id) draft. While a
     * delete is in flight the row is only hidden optimistically, so the draft stays put: a failed
     * delete restores the row, and the inspector must not close under the operator.
     */
    useEffect(() => {
        if (selected === null) {
            if (deleting) return;
            setDraft((current) => (current !== null && current.id < 0 ? current : null));
            return;
        }
        setDraft(selected);
    }, [deleting, selected]);

    const usedCodes = useMemo(() => new Set(rows.map((row) => row.code)), [rows]);
    const stats = useMemo<AttributesStats>(() => ({ total: rows.length }), [rows]);

    const visibleRows = useMemo(
        () => filterAndSortRows({ rows, search, sortKey, sortDir, locale: editingLocale }),
        [rows, search, sortKey, sortDir, editingLocale],
    );

    const submitting = createMutation.isPending || updateMutation.isPending;

    const startNew = useCallback(() => {
        setSelectedId(null);
        const sentinelId = -Date.now();
        setDraft({
            id: sentinelId,
            code: "",
            name: { fa: "", en: "" },
            nameDraft: { fa: "", en: "" },
            termCount: 0,
            orderBy: "menu_order",
            hasArchives: false,
        });
    }, []);

    const handleSelectRow = useCallback((id: number) => setSelectedId(id), []);
    const handleEdit = useCallback((id: number) => setSelectedId(id), []);

    const handleSave = useCallback(
        (next: AdminAttributeDraft) => {
            const isNew = next.id < 0;
            const name = next.nameDraft[editingLocale] ?? "";
            if (isNew) {
                createMutation.mutate(
                    {
                        name,
                        code: next.code,
                        hasArchives: next.hasArchives,
                        orderBy: next.orderBy,
                    },
                    {
                        onError: (error) => notifyMutationError(error, tCommon("saveFailed")),
                        onSuccess: (envelope) => {
                            const createdId = envelope.data.id;
                            setSelectedId(createdId);
                        },
                    },
                );
                return;
            }
            updateMutation.mutate(
                {
                    id: next.id,
                    name,
                    hasArchives: next.hasArchives,
                    orderBy: next.orderBy,
                },
                { onError: (error) => notifyMutationError(error, tCommon("saveFailed")) },
            );
        },
        [editingLocale, createMutation, updateMutation, tCommon],
    );

    const handleDelete = useCallback((id: number) => setPendingDeleteId(id), []);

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

    const handleSort = useCallback((key: AttributeSortKey) => {
        setSortKey((currentKey) => {
            if (currentKey === key) {
                setSortDir((currentDir) => (currentDir === "asc" ? "desc" : "asc"));
                return key;
            }
            setSortDir("asc");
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
                            sample={t("subtitleCount", { total: formatNumber(100, locale) })}
                        />
                    ) : (
                        t("subtitleCount", { total: formatNumber(stats.total, locale) })
                    )
                }
                help={<AttributesHelp />}
                primaryAction={
                    /** Swaps with the inspector commit instead of stacking two primaries (design-system spec §5.1 (4)). */
                    <Button variant={draft === null ? "primary" : "outline"} size="sm" type="button" onClick={startNew}>
                        <Plus aria-hidden="true" />
                        {t("addAttribute")}
                    </Button>
                }
            />

            <div className={workbenchGridClass}>
                <WorkbenchAside idle={draft === null} focusKey={draft?.id ?? null}>
                    <AttributeInspector
                        draft={draft}
                        selected={selected}
                        usedCodes={usedCodes}
                        locale={locale}
                        submitting={submitting}
                        onDraftChange={setDraft}
                        onSave={handleSave}
                        onDelete={handleDelete}
                        onClose={handleCloseInspector}
                    />
                </WorkbenchAside>

                <AttributesList
                    isLoading={isLoading}
                    rows={rows}
                    visibleRows={visibleRows}
                    selectedId={selectedId}
                    selectedIds={selectedIds}
                    search={search}
                    sortKey={sortKey}
                    sortDir={sortDir}
                    locale={locale}
                    onSearchChange={setSearch}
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
    row: AdminAttribute | null;
    pending: boolean;
    onCancel: () => void;
    onConfirm: () => void;
}

function DeleteOneDialog({ open, row: liveRow, pending, onCancel, onConfirm }: DeleteOneDialogProps) {
    const editingLocale = useEditingLocale().editingLocale as Locale;
    const t = useTranslations("Attributes.deleteDialog");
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
    const t = useTranslations("Attributes.bulkDeleteDialog");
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

interface FilterAndSortInput {
    rows: AdminAttribute[];
    search: string;
    sortKey: AttributeSortKey;
    sortDir: "asc" | "desc";
    locale: Locale;
}

function filterAndSortRows({ rows, search, sortKey, sortDir, locale }: FilterAndSortInput): AdminAttribute[] {
    const term = search.trim().toLowerCase();
    const filtered = rows.filter((row) => {
        if (term.length === 0) return true;
        const name = (row.name[locale] ?? "").toLowerCase();
        const code = row.code.toLowerCase();
        return name.includes(term) || code.includes(term);
    });
    const comparator = SORT_COMPARATORS[sortKey];
    const sorted = [...filtered].sort((a, b) => comparator(a, b, locale));
    return sortDir === "asc" ? sorted : sorted.reverse();
}

/** The page's how-to (what used to fill the idle inspector), one click away beside the title. */
function AttributesHelp() {
    const t = useTranslations("Attributes.inspector.empty");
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
