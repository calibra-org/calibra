"use client";

import {
    closestCenter,
    DndContext,
    type DragEndEvent,
    KeyboardSensor,
    PointerSensor,
    TouchSensor,
    useSensor,
    useSensors,
} from "@dnd-kit/core";
import { restrictToParentElement, restrictToVerticalAxis } from "@dnd-kit/modifiers";
import {
    arrayMove,
    SortableContext,
    sortableKeyboardCoordinates,
    useSortable,
    verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";

import { cn, FOCUS_RING } from "../../ui";

/**
 * A vertical drag-and-drop list for the footer's settings (columns, links in a column, social
 * profiles): pointer, touch (press and hold) and keyboard (Space, arrows, Space) through dnd-kit,
 * the same as the outline. Ordering is always drag and drop, never a number field. Lists nest (links
 * inside a column): each list has its own `DndContext`, so a drag never leaves its list.
 */
export interface SortableRowProps {
    /** The drag handle (a button): put it at the row's start. */
    handle: ReactNode;
    /** Row container props (ref + transform while dragging). */
    rowProps: { ref: (node: HTMLElement | null) => void; style: CSSProperties };
    dragging: boolean;
}

function Row({
    id,
    label,
    disabled,
    children,
}: {
    id: string;
    label: string;
    disabled: boolean;
    children: (props: SortableRowProps) => ReactNode;
}) {
    const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
        id,
        disabled,
    });
    const handle = (
        <button
            ref={setActivatorNodeRef}
            type="button"
            {...attributes}
            {...listeners}
            aria-label={label}
            title={label}
            disabled={disabled}
            className={cn(
                "grid w-7 shrink-0 cursor-grab touch-none place-items-center self-stretch rounded-control text-muted-foreground hover:bg-muted active:cursor-grabbing",
                FOCUS_RING,
            )}
        >
            <GripVertical aria-hidden="true" className="size-4" />
        </button>
    );
    return children({
        handle,
        rowProps: { ref: setNodeRef, style: { transform: CSS.Translate.toString(transform), transition } },
        dragging: isDragging,
    });
}

export function SortableList<T>({
    id,
    items,
    keyOf,
    labelOf,
    onMove,
    disabled = false,
    className,
    children,
}: {
    id: string;
    items: readonly T[];
    keyOf: (item: T) => string;
    /** The drag handle's accessible name for an item ("Move column «Help»"). */
    labelOf: (item: T) => string;
    onMove: (next: T[]) => void;
    disabled?: boolean;
    className?: string;
    children: (item: T, index: number, row: SortableRowProps) => ReactNode;
}) {
    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
        useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
        useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
    );
    const keys = items.map(keyOf);
    const onDragEnd = ({ active, over }: DragEndEvent) => {
        if (!over || active.id === over.id) return;
        const from = keys.indexOf(String(active.id));
        const to = keys.indexOf(String(over.id));
        if (from < 0 || to < 0) return;
        onMove(arrayMove([...items], from, to));
    };
    return (
        <DndContext
            id={id}
            sensors={sensors}
            collisionDetection={closestCenter}
            modifiers={[restrictToVerticalAxis, restrictToParentElement]}
            onDragEnd={onDragEnd}
        >
            <SortableContext items={keys} strategy={verticalListSortingStrategy}>
                <ul className={cn("flex flex-col gap-2", className)}>
                    {items.map((item, index) => (
                        <Row key={keys[index]} id={keys[index]!} label={labelOf(item)} disabled={disabled}>
                            {(row) => children(item, index, row)}
                        </Row>
                    ))}
                </ul>
            </SortableContext>
        </DndContext>
    );
}
