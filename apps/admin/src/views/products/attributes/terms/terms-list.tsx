"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { useEditingLocale } from "#/components/localized";
import { BulkSelectionBar } from "#/components/ui/bulk-selection-bar";
import { Checkbox } from "#/components/ui/checkbox";
import { SortableHandle, type SortableHandleProps, SortableList, useSortableItem } from "#/components/ui/sortable-list";
import { TableHead } from "#/components/ui/table";
import { GripVertical } from "#/icons";
import { formatNumber } from "#/lib/format";
import type { AdminAttributeTerm } from "#/lib/types";
import { cn } from "#/lib/utils";

import { SortHeader } from "../../_shared/sort-header";
import { workbenchListClass, workbenchScrollClass } from "../../_shared/workbench-layout";
import { SlugChip } from "../../_taxonomy-shared/slug-chip";
import {
    WorkbenchEmptyList,
    WorkbenchFooterCount,
    WorkbenchListHeader,
    WorkbenchRowActions,
    workbenchNameButtonClass,
    workbenchRowClass,
    workbenchRowOpen,
} from "../../_taxonomy-shared/workbench-list-parts";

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
    const mainLocale = useEditingLocale().mainLocale as Locale;
    const t = useTranslations("AttributeTerms");
    const tToolbar = useTranslations("AttributeTerms.toolbar");
    const tTable = useTranslations("AttributeTerms.table");
    const tBulk = useTranslations("AttributeTerms.bulk");
    const tSortable = useTranslations("Sortable");
    const allVisibleSelected = visibleRows.length > 0 && visibleRows.every((row) => selectedIds.has(row.id));
    const sortable = manualOrder?.sortable;
    const labelOf = (row: AdminAttributeTerm) => row.name[mainLocale] || tTable("untitled");

    const renderCells = (row: AdminAttributeTerm, handle: SortableHandleProps | null) => {
        const isSelected = selectedIds.has(row.id);
        const isActive = selectedId === row.id;
        return (
            <>
                {manualOrder === undefined ? null : (
                    <td className="w-8 ps-3 pe-0">{handle === null ? null : <SortableHandle {...handle} />}</td>
                )}
                <td className={cn("w-10 pe-2", manualOrder === undefined ? "ps-4" : "ps-2")}>
                    <Checkbox
                        aria-label={tToolbar("selectRow", { name: labelOf(row) })}
                        checked={isSelected}
                        onCheckedChange={() => onToggleSelected(row.id)}
                    />
                </td>
                <td className="max-w-0 px-3">
                    <button
                        type="button"
                        onClick={() => onSelectRow(row.id)}
                        title={labelOf(row)}
                        className={cn(workbenchNameButtonClass, row.colorHex ? "inline-flex items-center gap-2" : undefined)}
                    >
                        {row.colorHex ? <Swatch color={row.colorHex} /> : null}
                        {labelOf(row)}
                    </button>
                </td>
                <td className="max-w-0 px-3">
                    <SlugChip value={row.slug} />
                </td>
                <td className="w-px whitespace-nowrap ps-2 pe-4 text-end">
                    <WorkbenchRowActions
                        pinned={isActive}
                        editLabel={tTable("editAria", { name: labelOf(row) })}
                        deleteLabel={tTable("deleteAria", { name: labelOf(row) })}
                        onEdit={() => onEdit(row.id)}
                        onDelete={() => onDelete(row.id)}
                    />
                </td>
            </>
        );
    };
    const rowClass = (row: AdminAttributeTerm) => workbenchRowClass(selectedId === row.id || selectedIds.has(row.id));

    return (
        <div className={cn(workbenchListClass, "gap-0 p-0")}>
            <WorkbenchListHeader
                locale={locale}
                search={search}
                onSearchChange={onSearchChange}
                searchPlaceholder={tToolbar("searchPlaceholder")}
                clearSearchLabel={tToolbar("clearSearch")}
            />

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
                <EmptyList
                    hasSearch={search.length > 0}
                    totalTerms={rows.length}
                    onClear={() => {
                        onSearchChange("");
                    }}
                />
            ) : (
                <div className={workbenchScrollClass}>
                    <table className="w-full text-ui">
                        <thead>
                            <tr>
                                {manualOrder === undefined ? null : (
                                    <TableHead className="w-8 ps-3 pe-0">
                                        <span className="sr-only">{tSortable("column")}</span>
                                    </TableHead>
                                )}
                                <TableHead className={cn("w-10 pe-2", manualOrder === undefined ? "ps-4" : "ps-2")}>
                                    <Checkbox
                                        aria-label={tToolbar("selectAll")}
                                        checked={allVisibleSelected}
                                        onCheckedChange={onToggleAllSelected}
                                    />
                                </TableHead>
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
                                <TableHead className="w-px whitespace-nowrap pe-4">
                                    <span className="sr-only">{tTable("actions")}</span>
                                </TableHead>
                            </tr>
                        </thead>
                        {sortable === undefined ? (
                            // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- delegated row click; each row keeps its focusable name button for keyboard users
                            <tbody onClick={workbenchRowOpen(onSelectRow)}>
                                {visibleRows.map((row) => (
                                    <tr key={row.id} data-row-id={row.id} className={rowClass(row)}>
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
                                        className="flex items-center gap-3 rounded-md bg-card px-3 py-2 text-ui"
                                        style={{ width: source?.getBoundingClientRect().width }}
                                    >
                                        <GripVertical className="size-4 text-foreground" aria-hidden="true" />
                                        <span className="truncate font-medium">{labelOf(row)}</span>
                                        <SlugChip value={row.slug} />
                                    </div>
                                )}
                            >
                                {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- delegated row click; each row keeps its focusable name button for keyboard users */}
                                <tbody onClick={workbenchRowOpen(onSelectRow)}>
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

            <WorkbenchFooterCount total={rows.length}>
                {visibleRows.length === rows.length
                    ? t("footerCount.total", { total: formatNumber(rows.length, locale) })
                    : t("footerCount.partial", {
                          visible: formatNumber(visibleRows.length, locale),
                          total: formatNumber(rows.length, locale),
                      })}
            </WorkbenchFooterCount>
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
        <tr
            ref={setNodeRef}
            style={style}
            {...dataAttributes}
            data-row-id={id}
            className={cn(className, isDragging && "opacity-35")}
        >
            {children(handle)}
        </tr>
    );
}

interface EmptyListProps {
    hasSearch: boolean;
    totalTerms: number;
    onClear: () => void;
}

function EmptyList({ hasSearch, totalTerms, onClear }: EmptyListProps) {
    const t = useTranslations("AttributeTerms.emptyList");
    const copy = totalTerms === 0 && !hasSearch ? "empty" : "noResults";
    return (
        <WorkbenchEmptyList
            illustration="categories"
            noResults={copy === "noResults"}
            onClear={onClear}
            title={t(`${copy}.title`)}
            description={t(`${copy}.description`)}
        />
    );
}

/** A colour term's 16px swatch beside its name (the hairline keeps white and near-white visible). */
function Swatch({ color }: { color: string }) {
    return (
        <span
            aria-hidden="true"
            className="inline-block size-4 shrink-0 rounded-sm border border-border"
            style={{ backgroundColor: color }}
        />
    );
}
