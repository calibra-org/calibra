"use client";

import type { Locale } from "@calibra/shared/i18n";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { BulkSelectionBar } from "#/components/ui/bulk-selection-bar";
import { IconButton } from "#/components/ui/button";
import { Checkbox } from "#/components/ui/checkbox";
import { Input } from "#/components/ui/input";
import { SortableHandle, type SortableHandleProps, SortableList, useSortableItem } from "#/components/ui/sortable-list";
import { GripVertical, Pencil, Search, Trash2, X } from "#/icons";
import { formatNumber } from "#/lib/format";
import type { AdminAttributeTerm } from "#/lib/types";
import { cn } from "#/lib/utils";

import { SortHeader } from "../../_shared/sort-header";
import { SlugChip } from "../../_taxonomy-shared/slug-chip";

import type { TermSortKey } from "./attribute-terms-view";

interface TermsListProps {
    rows: AdminAttributeTerm[];
    visibleRows: AdminAttributeTerm[];
    selectedId: number | null;
    selectedIds: Set<number>;
    search: string;
    sortKey: TermSortKey;
    sortDir: "asc" | "desc";
    locale: Locale;
    onSearchChange: (value: string) => void;
    onSort: (key: TermSortKey) => void;
    onSelectRow: (id: number) => void;
    onToggleSelected: (id: number) => void;
    onToggleAllSelected: () => void;
    onClearSelected: () => void;
    onBulkDelete: () => void;
    onEdit: (id: number) => void;
    onDelete: (id: number) => void;
    /**
     * Present when the attribute is ordered manually (`order_by = menu_order`): a grip column that
     * switches back to the stored order, and — while that order is shown unfiltered — drag handles
     * to change it.
     */
    manualOrder?: {
        active: boolean;
        onActivate: () => void;
        sortable?: { onReorder: (ids: number[]) => void; disabled: boolean };
    };
}

/** Terms list — same shape as Tags. Flat, sortable, hover-only row actions, bulk delete. */
export function TermsList({
    rows,
    visibleRows,
    selectedId,
    selectedIds,
    search,
    sortKey,
    sortDir,
    locale,
    onSearchChange,
    onSort,
    onSelectRow,
    onToggleSelected,
    onToggleAllSelected,
    onClearSelected,
    onBulkDelete,
    onEdit,
    onDelete,
    manualOrder,
}: TermsListProps) {
    const t = useTranslations("AttributeTerms");
    const tToolbar = useTranslations("AttributeTerms.toolbar");
    const tTable = useTranslations("AttributeTerms.table");
    const tBulk = useTranslations("AttributeTerms.bulk");
    const tSortable = useTranslations("Sortable");
    const allVisibleSelected = visibleRows.length > 0 && visibleRows.every((row) => selectedIds.has(row.id));
    const sortable = manualOrder?.sortable;
    const labelOf = (row: AdminAttributeTerm) => row.name[locale] || tTable("untitled");

    const renderCells = (row: AdminAttributeTerm, handle: SortableHandleProps | null) => {
        const isSelected = selectedIds.has(row.id);
        const isActive = selectedId === row.id;
        return (
            <>
                {manualOrder === undefined ? null : (
                    <td className="w-10 px-2 py-2">{handle === null ? null : <SortableHandle {...handle} />}</td>
                )}
                <td className="w-10 px-3 py-2">
                    <Checkbox
                        aria-label={tToolbar("selectRow", { name: labelOf(row) })}
                        checked={isSelected}
                        onCheckedChange={() => onToggleSelected(row.id)}
                    />
                </td>
                <td className="px-3 py-2">
                    <button
                        type="button"
                        onClick={() => onSelectRow(row.id)}
                        className={cn(
                            "block max-w-full truncate text-start font-medium",
                            isActive ? "text-primary" : "text-foreground hover:text-primary",
                        )}
                    >
                        {labelOf(row)}
                    </button>
                </td>
                <td className="px-3 py-2">
                    <SlugChip value={row.slug} />
                </td>
                <td className="w-32 px-3 py-2 text-end">
                    <div
                        className={cn(
                            "inline-flex items-center gap-1 opacity-50 transition-opacity pointer-coarse:opacity-100",
                            "group-focus-within:opacity-100 group-hover:opacity-100",
                            isActive && "opacity-100",
                        )}
                    >
                        <IconButton
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={tTable("editAria", { name: labelOf(row) })}
                            onClick={() => onEdit(row.id)}
                        >
                            <Pencil className="size-3.5" aria-hidden="true" />
                        </IconButton>
                        <IconButton
                            type="button"
                            variant="ghost"
                            size="sm"
                            tone="danger"
                            aria-label={tTable("deleteAria", { name: labelOf(row) })}
                            onClick={() => onDelete(row.id)}
                        >
                            <Trash2 className="size-3.5" aria-hidden="true" />
                        </IconButton>
                    </div>
                </td>
            </>
        );
    };
    const rowClass = (row: AdminAttributeTerm) =>
        cn(
            "group border-border/40 border-b transition-colors last:border-b-0",
            selectedId === row.id ? "bg-primary/5" : "hover:bg-muted/40",
            selectedIds.has(row.id) && "bg-primary/10",
        );

    return (
        <div className="flex min-w-0 flex-col gap-3 rounded-2xl border border-border/60 bg-card p-4 shadow-sm">
            <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-0 flex-1">
                    <Search
                        className="pointer-events-none absolute start-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                        aria-hidden="true"
                    />
                    <Input
                        value={search}
                        onChange={(event) => onSearchChange(event.target.value)}
                        placeholder={tToolbar("searchPlaceholder")}
                        className="h-9 ps-9"
                    />
                    {search.length > 0 && (
                        <button
                            type="button"
                            aria-label={tToolbar("clearSearch")}
                            onClick={() => onSearchChange("")}
                            className="absolute end-2 top-1/2 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                            <X className="size-3.5" aria-hidden="true" />
                        </button>
                    )}
                </div>
            </div>

            <BulkSelectionBar
                count={selectedIds.size}
                locale={locale}
                labels={{
                    selected: tBulk("selected", { count: selectedIds.size }),
                    cancel: tBulk("clear"),
                    delete: tBulk("delete"),
                }}
                onCancel={onClearSelected}
                onDelete={onBulkDelete}
            />

            {visibleRows.length === 0 ? (
                <EmptyList hasSearch={search.length > 0} totalTerms={rows.length} />
            ) : (
                <div className="overflow-x-auto rounded-xl border border-border/60">
                    <table className="w-full text-sm">
                        <thead>
                            <tr className="border-border/60 border-b bg-muted/40 text-muted-foreground text-xs">
                                {manualOrder === undefined ? null : (
                                    <th className="w-10 px-2 py-2">
                                        <IconButton
                                            type="button"
                                            variant="ghost"
                                            size="sm"
                                            aria-label={tSortable("column")}
                                            aria-pressed={manualOrder.active}
                                            onClick={manualOrder.onActivate}
                                            className={cn(manualOrder.active && "text-foreground")}
                                        >
                                            <GripVertical className="size-3.5" aria-hidden="true" />
                                        </IconButton>
                                    </th>
                                )}
                                <th className="w-10 px-3 py-2">
                                    <Checkbox
                                        aria-label={tToolbar("selectAll")}
                                        checked={allVisibleSelected}
                                        onCheckedChange={onToggleAllSelected}
                                    />
                                </th>
                                <SortHeader
                                    label={tTable("name")}
                                    active={sortKey === "name"}
                                    direction={sortDir}
                                    onClick={() => onSort("name")}
                                />
                                <SortHeader
                                    label={tTable("slug")}
                                    active={sortKey === "slug"}
                                    direction={sortDir}
                                    onClick={() => onSort("slug")}
                                />
                                <th className="w-32 px-3 py-2 text-end font-medium">{tTable("actions")}</th>
                            </tr>
                        </thead>
                        {sortable === undefined ? (
                            <tbody>
                                {visibleRows.map((row) => (
                                    <tr key={row.id} className={rowClass(row)}>
                                        {renderCells(row, null)}
                                    </tr>
                                ))}
                            </tbody>
                        ) : (
                            <SortableList
                                id="attribute-terms"
                                items={visibleRows}
                                getId={(row) => row.id}
                                getLabel={labelOf}
                                onReorder={(ids) => sortable.onReorder(ids as number[])}
                                disabled={sortable.disabled}
                                renderOverlay={(row, source) => (
                                    <div
                                        className="flex items-center gap-3 rounded-md bg-card px-3 py-2 text-sm"
                                        style={{ width: source?.getBoundingClientRect().width }}
                                    >
                                        <GripVertical className="size-4 text-foreground" aria-hidden="true" />
                                        <span className="truncate font-medium">{labelOf(row)}</span>
                                        <SlugChip value={row.slug} />
                                    </div>
                                )}
                            >
                                <tbody>
                                    {visibleRows.map((row) => (
                                        <SortableTermRow key={row.id} id={row.id} className={rowClass(row)}>
                                            {(handle) => renderCells(row, handle)}
                                        </SortableTermRow>
                                    ))}
                                </tbody>
                            </SortableList>
                        )}
                    </table>
                </div>
            )}

            <FooterCount visible={visibleRows.length} total={rows.length} locale={locale} t={t} />
        </div>
    );
}

/** One draggable term row. */
function SortableTermRow({
    id,
    className,
    children,
}: {
    id: number;
    className: string;
    children: (handle: SortableHandleProps) => ReactNode;
}) {
    const { setNodeRef, style, isDragging, handle, dataAttributes } = useSortableItem(id);
    return (
        <tr ref={setNodeRef} style={style} {...dataAttributes} className={cn(className, isDragging && "opacity-35")}>
            {children(handle)}
        </tr>
    );
}

interface FooterCountProps {
    visible: number;
    total: number;
    locale: Locale;
    t: ReturnType<typeof useTranslations<"AttributeTerms">>;
}

function FooterCount({ visible, total, locale, t }: FooterCountProps) {
    if (total === 0) return null;
    if (visible === total) {
        return <p className="text-muted-foreground text-xs">{t("footerCount.total", { total: formatNumber(total, locale) })}</p>;
    }
    return (
        <p className="text-muted-foreground text-xs">
            {t("footerCount.partial", {
                visible: formatNumber(visible, locale),
                total: formatNumber(total, locale),
            })}
        </p>
    );
}

interface EmptyListProps {
    hasSearch: boolean;
    totalTerms: number;
}

function EmptyList({ hasSearch, totalTerms }: EmptyListProps): ReactNode {
    const t = useTranslations("AttributeTerms.emptyList");
    if (totalTerms === 0 && !hasSearch) {
        return (
            <div className="flex min-h-[300px] flex-col items-center justify-center gap-3 rounded-xl border border-dashed bg-muted/20 p-12 text-center">
                <div className="grid size-12 place-items-center rounded-full bg-primary/10 text-primary">
                    <Search className="size-5" aria-hidden="true" />
                </div>
                <div className="flex flex-col gap-1">
                    <h3 className="font-medium text-foreground">{t("empty.title")}</h3>
                    <p className="max-w-sm text-muted-foreground text-sm">{t("empty.description")}</p>
                </div>
            </div>
        );
    }
    return (
        <div className="flex min-h-[300px] flex-col items-center justify-center gap-3 rounded-xl border border-dashed bg-muted/20 p-12 text-center">
            <div className="grid size-12 place-items-center rounded-full bg-primary/10 text-primary">
                <Search className="size-5" aria-hidden="true" />
            </div>
            <div className="flex flex-col gap-1">
                <h3 className="font-medium text-foreground">{t("noResults.title")}</h3>
                <p className="max-w-sm text-muted-foreground text-sm">{t("noResults.description")}</p>
            </div>
        </div>
    );
}
