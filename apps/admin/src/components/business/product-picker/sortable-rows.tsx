"use client";

import type { ReactNode } from "react";

import { SortableHandle, SortableItem, SortableList } from "#/components/ui/sortable-list";
import type { PickerRowState } from "#/lib/queries/product-picker";
import { cn } from "#/lib/utils";

export interface SortableRowsProps {
    id: string;
    rows: readonly PickerRowState[];
    label?: string;
    nameOf: (row: PickerRowState) => string;
    onReorder: (ids: number[]) => void;
    /** A row's content after its grip (the product and its remove button). */
    renderRow: (row: PickerRowState) => ReactNode;
    /** The lifted copy that follows the pointer. */
    renderOverlay: (row: PickerRowState) => ReactNode;
    listClass: string;
    rowClass: string;
}

/**
 * The selected list in drag-and-drop order (upsells, grouped members, a collection). Its own module
 * so drag-and-drop downloads only where a list is sortable, not with every picker; until it arrives
 * `SelectedProducts` draws the same rows with a grip-sized gap.
 */
export function SortableRows({
    id,
    rows,
    label,
    nameOf,
    onReorder,
    renderRow,
    renderOverlay,
    listClass,
    rowClass,
}: SortableRowsProps) {
    return (
        <SortableList
            id={id}
            items={[...rows]}
            getId={(row) => row.id}
            getLabel={nameOf}
            onReorder={(order) => onReorder(order.map(Number))}
            renderOverlay={renderOverlay}
        >
            <ul aria-label={label} className={listClass}>
                {rows.map((row) => (
                    <SortableItem key={row.id} id={row.id} className={cn(rowClass, "ps-1")}>
                        {(handle) => (
                            <>
                                <SortableHandle {...handle} />
                                {renderRow(row)}
                            </>
                        )}
                    </SortableItem>
                ))}
            </ul>
        </SortableList>
    );
}
