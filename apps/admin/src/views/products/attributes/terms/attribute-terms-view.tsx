"use client";

import { FillPage, OverlayTarget, useFrozenWhileClosing } from "@raayti/panel-kit";
import { useTabTitle } from "@raayti/panel-kit/tab";
import type { Locale } from "@raayti/shared/i18n";
import { titleParts, titleValue } from "@raayti/shared/tab";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useState } from "react";

import { useEditingLocale } from "#/components/localized";
import { localizedRowText } from "#/components/localized/translation-rows";
import { PageHeader } from "#/components/PageHeader";
import { RecordOverflowMenu } from "#/components/record/record-header";
import {
    AlertDialog,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "#/components/ui/alert-dialog";
import { Button } from "#/components/ui/button";
import { Plus, Settings2, Trash2 } from "#/icons";
import { formatNumber } from "#/lib/format";
import { useAttribute } from "#/lib/queries/attributes";
import { useSortableOrder } from "#/lib/queries/use-sortable-order";
import { routes } from "#/lib/routes";
import type { AdminAttribute, AdminAttributeTerm } from "#/lib/types";

import { notifyMutationError } from "../../_shared/taxonomy-mutations";
import { TaxonomyErrorState, TaxonomyWorkbenchSkeleton } from "../../_shared/taxonomy-states";
import { WorkbenchAside, workbenchGridClass } from "../../_shared/workbench-layout";

import { AttributeSettingsDialog } from "./attribute-settings-dialog";
import {
    useAttributeTermsList,
    useBulkDeleteAttributeTerms,
    useReorderAttributeTerms,
    useCreateAttributeTerm,
    useDeleteAttributeTerm,
    useUpdateAttributeTerm,
} from "./queries";
import { type AdminAttributeTermDraft, TermInspector } from "./term-inspector";
import { TermsList } from "./terms-list";

/** `manual` is the stored drag-and-drop order (`menu_order`), the server's default listing order. */
export type TermSortKey = "manual" | "name" | "slug";

interface AttributeTermsViewProps {
    attributeId: number;
}

const SORT_COMPARATORS: Record<TermSortKey, (a: AdminAttributeTerm, b: AdminAttributeTerm, locale: Locale) => number> = {
    manual: () => 0,
    name: (a, b, locale) => (a.name[locale] ?? "").localeCompare(b.name[locale] ?? "", locale),
    slug: (a, b) => a.slug.localeCompare(b.slug, "en"),
};

/**
 * Page entry point. Resolves the attribute and its terms client-side through the admin proxy.
 * Renders a workbench skeleton while either request is in flight and a retry-able error state when
 * either one fails (a missing attribute arrives as a 404) — then mounts the workbench.
 */
export function AttributeTermsView({ attributeId }: AttributeTermsViewProps) {
    const attribute = useAttribute(attributeId);
    const terms = useAttributeTermsList({ attributeId, limit: 200 });

    if (attribute.isPending || terms.isPending) return <TaxonomyWorkbenchSkeleton />;
    if (attribute.data === undefined || terms.data === undefined) {
        return (
            <TaxonomyErrorState
                onRetry={() => {
                    void attribute.refetch();
                    void terms.refetch();
                }}
            />
        );
    }
    return <AttributeTermsWorkbench attribute={attribute.data} initialRows={terms.data} />;
}

interface AttributeTermsWorkbenchProps {
    attribute: AdminAttribute;
    initialRows: AdminAttributeTerm[];
}

/**
 * Top-level client workbench for the per-attribute terms page. Mirrors the Tags workbench
 * shape — flat list + inspector with optimistic CRUD via React Query. Selection lifts to the
 * parent so the inspector reacts to row clicks without an extra mount.
 */
function AttributeTermsWorkbench({ attribute, initialRows }: AttributeTermsWorkbenchProps) {
    const editingLocale = useEditingLocale().editingLocale as Locale;
    const t = useTranslations("AttributeTerms");
    const tCommon = useTranslations("Common");
    const locale = useLocale() as Locale;

    useTabTitle(titleParts(titleValue(attribute.name[editingLocale] || attribute.code, locale), t("tab")));

    const query = useAttributeTermsList({ attributeId: attribute.id, limit: 200 });
    const rows = query.data ?? initialRows;

    const [search, setSearch] = useState("");
    const isManual = attribute.orderBy === "menu_order";
    const [sortKey, setSortKey] = useState<TermSortKey>(isManual ? "manual" : "name");
    const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
    const [selectedId, setSelectedId] = useState<number | null>(null);
    const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set());
    const [draft, setDraft] = useState<AdminAttributeTermDraft | null>(null);
    const [pendingDeleteId, setPendingDeleteId] = useState<number | null>(null);
    const [pendingBulkDelete, setPendingBulkDelete] = useState(false);
    const [settingsOpen, setSettingsOpen] = useState<AdminAttribute | null>(null);

    const createMutation = useCreateAttributeTerm();
    const updateMutation = useUpdateAttributeTerm();
    const deleteMutation = useDeleteAttributeTerm();
    const bulkDeleteMutation = useBulkDeleteAttributeTerms();
    const deleting = deleteMutation.isPending || bulkDeleteMutation.isPending;

    const selected = useMemo<AdminAttributeTermDraft | null>(
        () => (selectedId === null ? null : (rows.find((row) => row.id === selectedId) ?? null)),
        [rows, selectedId],
    );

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
        setDraft({ ...selected, description: selected.description ?? { fa: "", en: "" } });
    }, [deleting, selected]);

    const reorderMutation = useReorderAttributeTerms(attribute.id);
    const order = useSortableOrder({
        items: rows,
        getId: (row: AdminAttributeTerm) => row.id,
        persist: reorderMutation.mutateAsync,
    });
    /** Dragging only makes sense on the full list in its stored order — not while searching or sorted by name. */
    const canReorder = isManual && sortKey === "manual" && search.trim().length === 0;

    const visibleRows = useMemo(
        () => filterAndSortRows({ rows: order.ordered, search, sortKey, sortDir, locale: editingLocale }),
        [order.ordered, search, sortKey, sortDir, editingLocale],
    );

    const submitting = createMutation.isPending || updateMutation.isPending;

    const startNew = useCallback(() => {
        setSelectedId(null);
        const sentinelId = -Date.now();
        setDraft({
            id: sentinelId,
            attributeId: attribute.id,
            name: { fa: "", en: "" },
            slug: "",
            description: { fa: "", en: "" },
        });
    }, [attribute.id]);

    const handleSelectRow = useCallback((id: number) => setSelectedId(id), []);
    const handleEdit = useCallback((id: number) => setSelectedId(id), []);

    const handleSave = useCallback(
        (next: AdminAttributeTermDraft) => {
            const isNew = next.id < 0;
            const description = next.description?.[editingLocale] ?? null;
            const name = next.name[editingLocale] ?? "";
            if (isNew) {
                createMutation.mutate(
                    {
                        attributeId: attribute.id,
                        name,
                        slug: next.slug.length > 0 ? next.slug : null,
                        description,
                    },
                    {
                        onError: (error) => notifyMutationError(error, tCommon("saveFailed")),
                        onSuccess: (envelope) => {
                            const createdId = envelope.data.id;
                            setSelectedId(createdId);
                            setDraft({
                                id: createdId,
                                attributeId: attribute.id,
                                name: localizedRowText(envelope.data, "name", envelope.data.name),
                                slug: envelope.data.slug,
                                description: next.description,
                            });
                        },
                    },
                );
                return;
            }
            updateMutation.mutate(
                {
                    attributeId: attribute.id,
                    id: next.id,
                    name,
                    slug: next.slug,
                    description,
                },
                { onError: (error) => notifyMutationError(error, tCommon("saveFailed")) },
            );
        },
        [attribute.id, createMutation, updateMutation, tCommon, editingLocale],
    );

    const handleDelete = useCallback((id: number) => setPendingDeleteId(id), []);

    const confirmDelete = useCallback(() => {
        if (pendingDeleteId === null) return;
        const id = pendingDeleteId;
        deleteMutation.mutate(
            { attributeId: attribute.id, id },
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
    }, [attribute.id, deleteMutation, pendingDeleteId, selectedId, tCommon]);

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
            { attributeId: attribute.id, ids },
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
    }, [attribute.id, bulkDeleteMutation, selectedId, selectedIds, tCommon]);

    /**
     * A header click cycles ascending → descending; in the custom order a third click goes back to
     * the stored drag order (the header no longer carries its own grip button).
     */
    const handleSort = useCallback(
        (key: TermSortKey) => {
            if (sortKey === key && sortDir === "desc" && isManual) {
                setSortKey("manual");
                setSortDir("asc");
                return;
            }
            if (sortKey === key) {
                setSortDir(sortDir === "asc" ? "desc" : "asc");
                return;
            }
            setSortKey(key);
            setSortDir("asc");
        },
        [isManual, sortDir, sortKey],
    );

    const handleCloseInspector = useCallback(() => {
        setSelectedId(null);
        setDraft(null);
    }, []);
    const attributeName = attribute.name[editingLocale] || attribute.code;
    const tOrderBy = useTranslations("Attributes.orderBy");

    return (
        <FillPage className="gap-3">
            <PageHeader
                title={attributeName}
                subtitle={
                    <>
                        {t("meta.code")} <bdi dir="ltr">{attribute.code}</bdi>
                        {" · "}
                        {t("meta.terms", { count: rows.length, formatted: formatNumber(rows.length, locale) })}
                        {" · "}
                        {t("meta.order", { order: tOrderBy(attribute.orderBy) })}
                    </>
                }
                back={{ href: routes.products.attributes.generate(), label: t("backToAttributes") }}
                overflow={
                    <RecordOverflowMenu
                        items={[
                            {
                                id: "settings",
                                label: t("settings.title"),
                                icon: <Settings2 aria-hidden="true" />,
                                onSelect: () => setSettingsOpen(attribute),
                            },
                        ]}
                    />
                }
                primaryAction={
                    /** Swaps with the inspector commit instead of stacking two primaries (design-system spec §5.1 (4)). */
                    <Button variant={draft === null ? "primary" : "outline"} size="sm" type="button" onClick={startNew}>
                        <Plus aria-hidden="true" />
                        {t("addTerm")}
                    </Button>
                }
            />

            <div className={workbenchGridClass}>
                <WorkbenchAside idle={draft === null} focusKey={draft?.id ?? null}>
                    <TermInspector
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

                <TermsList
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
                    manualOrder={
                        isManual
                            ? {
                                  active: sortKey === "manual",
                                  onActivate: () => setSortKey("manual"),
                                  sortable: canReorder
                                      ? { onReorder: (ids) => order.reorder(ids), disabled: order.isSaving }
                                      : undefined,
                              }
                            : undefined
                    }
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
            <OverlayTarget target={settingsOpen} identity={(row) => row.id}>
                {(row, { open }) => <AttributeSettingsDialog open={open} attribute={row} onClose={() => setSettingsOpen(null)} />}
            </OverlayTarget>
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
    row: AdminAttributeTerm | null;
    pending: boolean;
    onCancel: () => void;
    onConfirm: () => void;
}

function DeleteOneDialog({ open, row: liveRow, pending, onCancel, onConfirm }: DeleteOneDialogProps) {
    const editingLocale = useEditingLocale().editingLocale as Locale;
    const t = useTranslations("AttributeTerms.deleteDialog");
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
    const t = useTranslations("AttributeTerms.bulkDeleteDialog");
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
    rows: AdminAttributeTerm[];
    search: string;
    sortKey: TermSortKey;
    sortDir: "asc" | "desc";
    locale: Locale;
}

function filterAndSortRows({ rows, search, sortKey, sortDir, locale }: FilterAndSortInput): AdminAttributeTerm[] {
    const term = search.trim().toLowerCase();
    const filtered = rows.filter((row) => {
        if (term.length === 0) return true;
        const name = (row.name[locale] ?? "").toLowerCase();
        const slug = row.slug.toLowerCase();
        return name.includes(term) || slug.includes(term);
    });
    if (sortKey === "manual") return filtered;
    const comparator = SORT_COMPARATORS[sortKey];
    const sorted = [...filtered].sort((a, b) => comparator(a, b, locale));
    return sortDir === "asc" ? sorted : sorted.reverse();
}
