"use client";

import type { DraggableAttributes } from "@dnd-kit/core";
import type { SyntheticListenerMap } from "@dnd-kit/core/dist/hooks/utilities";
import { createContext, type ReactNode, useContext, useMemo } from "react";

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
}

const EMPTY: ColumnDragHandle = { isDragging: false, isDraggable: false };

const ColumnDragHandleContext = createContext<ColumnDragHandle>(EMPTY);

interface ProviderProps extends ColumnDragHandle {
    children: ReactNode;
}

/**
 * Forwards the active draggable's attributes/listeners from the wrapping `<th>` down to a
 * `<DataTableColumnHeader>` grip button. Lets the title remain a button (sort cycle) while the
 * grip handle is the only thing that initiates a drag.
 */
export function ColumnDragHandleProvider({ children, attributes, listeners, isDragging, isDraggable, onSortKey }: ProviderProps) {
    const value = useMemo<ColumnDragHandle>(
        () => ({ attributes, listeners, isDragging, isDraggable, onSortKey }),
        [attributes, listeners, isDragging, isDraggable, onSortKey],
    );
    return <ColumnDragHandleContext.Provider value={value}>{children}</ColumnDragHandleContext.Provider>;
}

export function useColumnDragHandle(): ColumnDragHandle {
    return useContext(ColumnDragHandleContext);
}
