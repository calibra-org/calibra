"use client";

import type { DraggableAttributes } from "@dnd-kit/core";
import type { SyntheticListenerMap } from "@dnd-kit/core/dist/hooks/utilities";
import { createContext, type ReactNode, useContext, useMemo } from "react";

import type { PinSide } from "./table-layout";

/** `left` / `right` are physical (where they point on screen); `start` / `end` follow reading order. */
export type ColumnMoveTarget = "left" | "right" | "start" | "end";

/**
 * What a column's header menu can do to its column, supplied by the grid. Absent when the header
 * is rendered outside a `DataTable` (or the grid has nothing to offer for this column).
 */
export interface ColumnMenuActions {
    /** Whether the move submenu applies (visible, unpinned, and the grid has an order setter). */
    movable: boolean;
    canMove: (to: ColumnMoveTarget) => boolean;
    move: (to: ColumnMoveTarget) => void;
    /** The column's current pin side, or `null` when the grid doesn't let it be (un)pinned. */
    pinSide: PinSide | null;
    pin: (side: PinSide) => void;
    /** Whether the width actions apply. */
    resizable: boolean;
    autoFit: () => void;
    resetWidth: () => void;
}

interface ColumnDragHandle {
    attributes?: DraggableAttributes;
    listeners?: SyntheticListenerMap;
    isDragging: boolean;
    isDraggable: boolean;
    /**
     * Lets the header renderer tell its `<th>` which sort key it drives. Column ids and API sort
     * fields often differ (`date` vs `created_at`), and the `<th>` needs the sort key to publish
     * `aria-sort`.
     */
    onSortKey?: (key: string | undefined) => void;
    menu?: ColumnMenuActions;
}

const EMPTY: ColumnDragHandle = { isDragging: false, isDraggable: false };

const ColumnDragHandleContext = createContext<ColumnDragHandle>(EMPTY);

interface ProviderProps extends ColumnDragHandle {
    children: ReactNode;
}

/**
 * Forwards the grid's per-column affordances from the wrapping `<th>` down to a
 * `<DataTableColumnHeader>`: the draggable's attributes/listeners for the grip, the sort-key
 * report for `aria-sort`, and the header menu's move / pin / width actions.
 */
export function ColumnDragHandleProvider({
    children,
    attributes,
    listeners,
    isDragging,
    isDraggable,
    onSortKey,
    menu,
}: ProviderProps) {
    const value = useMemo<ColumnDragHandle>(
        () => ({ attributes, listeners, isDragging, isDraggable, onSortKey, menu }),
        [attributes, listeners, isDragging, isDraggable, onSortKey, menu],
    );
    return <ColumnDragHandleContext.Provider value={value}>{children}</ColumnDragHandleContext.Provider>;
}

export function useColumnDragHandle(): ColumnDragHandle {
    return useContext(ColumnDragHandleContext);
}
