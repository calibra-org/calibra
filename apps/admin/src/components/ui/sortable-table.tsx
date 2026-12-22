"use client";

import { useTranslations } from "next-intl";
import type { MouseEvent, ReactNode } from "react";

import { GripVertical } from "#/icons";
import { cn } from "#/lib/utils";

import { SortableHandle, type SortableId, SortableList, type SortableMove, useSortableItem } from "./sortable-list";
import { TableHead } from "./table";

/** What a `DataTable` needs to turn its rows into a drag-and-drop ordered list. */
export interface DataTableSortable<T> {
    /** Stable id for the `DndContext` (unique per page). */
    id: string;
    getLabel: (row: T) => string;
    onReorder: (ids: SortableId[], move: SortableMove) => void;
    canMove?: (move: SortableMove) => true | string;
    /** Locks dragging (e.g. while the order saves). */
    disabled?: boolean;
}

/** The leading header cell of a sortable table: an empty grip column with an accessible name. */
export function SortableHeaderCell({ className }: { className?: string }) {
    const t = useTranslations("Sortable");
    return (
        <TableHead className={cn("w-10 ps-2 pe-0", className)}>
            <span className="sr-only">{t("column")}</span>
        </TableHead>
    );
}

interface SortableRowsProps<T> {
    rows: T[];
    getRowKey: (row: T, index: number) => SortableId;
    sortable: DataTableSortable<T>;
    /** The row's `<td>` cells (without the grip cell). */
    renderCells: (row: T, index: number) => ReactNode;
    rowClassName?: string;
    /** A row click handler factory (the `DataTable`'s `onRowOpen`, already filtered for control clicks). */
    onRowClick?: (row: T) => (event: MouseEvent) => void;
}

/**
 * `<tbody>` of a sortable `DataTable`: one grip cell per row plus the table's own cells. The drag
 * preview is a one-row `<table>` whose cells copy the picked-up row's measured widths, so the row
 * lifts out whole instead of collapsing to its content.
 */
export function SortableTableBody<T>({ rows, getRowKey, sortable, renderCells, rowClassName, onRowClick }: SortableRowsProps<T>) {
    const indexOf = new Map(rows.map((row, index) => [row, index]));
    return (
        <SortableList
            id={sortable.id}
            items={rows}
            getId={(row) => getRowKey(row, indexOf.get(row) ?? 0)}
            getLabel={sortable.getLabel}
            onReorder={sortable.onReorder}
            canMove={sortable.canMove}
            disabled={sortable.disabled}
            renderOverlay={(row, source) => <RowPreview source={source}>{renderCells(row, indexOf.get(row) ?? 0)}</RowPreview>}
        >
            <tbody>
                {rows.map((row, index) => (
                    <SortableTableRow
                        key={getRowKey(row, index)}
                        id={getRowKey(row, index)}
                        className={rowClassName}
                        onClick={onRowClick?.(row)}
                    >
                        {renderCells(row, index)}
                    </SortableTableRow>
                ))}
            </tbody>
        </SortableList>
    );
}

function SortableTableRow({
    id,
    className,
    onClick,
    children,
}: {
    id: SortableId;
    className?: string;
    onClick?: (event: MouseEvent) => void;
    children: ReactNode;
}) {
    const { setNodeRef, style, isDragging, handle, dataAttributes } = useSortableItem(id);
    return (
        <tr
            ref={setNodeRef}
            style={style}
            {...dataAttributes}
            onClick={onClick}
            className={cn(className, isDragging && "opacity-35")}
        >
            <td className="w-10 ps-2 pe-0 py-1">
                <SortableHandle {...handle} />
            </td>
            {children}
        </tr>
    );
}

/** A floating copy of the dragged row, sized cell-for-cell like the source row. */
function RowPreview({ source, children }: { source: HTMLElement | null; children: ReactNode }) {
    const widths = source === null ? [] : Array.from(source.children, (cell) => cell.getBoundingClientRect().width);
    const dir = source === null ? undefined : getComputedStyle(source).direction;
    return (
        <table dir={dir} className="w-full table-fixed bg-card text-ui" style={{ width: source?.getBoundingClientRect().width }}>
            {widths.length > 0 ? (
                <colgroup>
                    {widths.map((width, index) => (
                        // oxlint-disable-next-line react/no-array-index-key -- columns are positional and never reorder inside one preview
                        <col key={index} style={{ width }} />
                    ))}
                </colgroup>
            ) : null}
            <tbody>
                <tr>
                    <td className="w-10 ps-2 pe-0 py-1">
                        <span className="inline-flex size-7 items-center justify-center text-foreground">
                            <GripVertical className="size-4" aria-hidden="true" />
                        </span>
                    </td>
                    {children}
                </tr>
            </tbody>
        </table>
    );
}

/**
 * Phone layout of a sortable `DataTable` (`stackOnMobile`): one draggable card per row, the grip
 * at the card's inline-start corner.
 */
export function SortableStackedRows<T>({
    rows,
    getRowKey,
    sortable,
    renderCard,
    onRowClick,
}: {
    rows: T[];
    getRowKey: (row: T, index: number) => SortableId;
    sortable: DataTableSortable<T>;
    renderCard: (row: T, index: number) => ReactNode;
    onRowClick?: (row: T) => (event: MouseEvent) => void;
}) {
    const indexOf = new Map(rows.map((row, index) => [row, index]));
    return (
        <SortableList
            id={`${sortable.id}-cards`}
            items={rows}
            getId={(row) => getRowKey(row, indexOf.get(row) ?? 0)}
            getLabel={sortable.getLabel}
            onReorder={sortable.onReorder}
            canMove={sortable.canMove}
            disabled={sortable.disabled}
            renderOverlay={(row, source) => (
                <div className="rounded-lg bg-card p-4 text-ui" style={{ width: source?.getBoundingClientRect().width }}>
                    {renderCard(row, indexOf.get(row) ?? 0)}
                </div>
            )}
        >
            <ul className="flex flex-col gap-3 sm:hidden">
                {rows.map((row, index) => (
                    <SortableCard key={getRowKey(row, index)} id={getRowKey(row, index)} onClick={onRowClick?.(row)}>
                        {renderCard(row, index)}
                    </SortableCard>
                ))}
            </ul>
        </SortableList>
    );
}

function SortableCard({ id, onClick, children }: { id: SortableId; onClick?: (event: MouseEvent) => void; children: ReactNode }) {
    const { setNodeRef, style, isDragging, handle, dataAttributes } = useSortableItem(id);
    return (
        // oxlint-disable-next-line jsx-a11y/click-events-have-key-events -- a pointer shortcut only: the card's own link or edit action stays the keyboard path in
        <li
            ref={setNodeRef}
            style={style}
            {...dataAttributes}
            onClick={onClick}
            className={cn(
                "flex gap-2 rounded-lg border border-border bg-card p-4 text-ui",
                onClick !== undefined && "cursor-pointer",
                isDragging && "opacity-35",
            )}
        >
            <SortableHandle {...handle} className="-ms-2 -mt-1" />
            <div className="flex min-w-0 flex-1 flex-col gap-3">{children}</div>
        </li>
    );
}
