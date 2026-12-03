"use client";

import {
    type Announcements,
    closestCenter,
    DndContext,
    type DragEndEvent,
    DragOverlay,
    type DragStartEvent,
    type DropAnimation,
    defaultDropAnimationSideEffects,
    KeyboardSensor,
    MouseSensor,
    type ScreenReaderInstructions,
    TouchSensor,
    type UniqueIdentifier,
    useSensor,
    useSensors,
} from "@dnd-kit/core";
import { restrictToVerticalAxis } from "@dnd-kit/modifiers";
import {
    arrayMove,
    SortableContext,
    type SortingStrategy,
    sortableKeyboardCoordinates,
    useSortable,
    verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useTranslations } from "next-intl";
import {
    type ButtonHTMLAttributes,
    createContext,
    type CSSProperties,
    type ReactNode,
    useCallback,
    useContext,
    useMemo,
    useState,
} from "react";
import { createPortal } from "react-dom";

import { GripVertical } from "#/icons";
import { cn } from "#/lib/utils";

export type SortableId = string | number;

/** One committed move: the item, where it was and where it went (zero-based). */
export interface SortableMove {
    id: SortableId;
    from: number;
    to: number;
}

export interface SortableListProps<T> {
    /** Stable `DndContext` id — keeps dnd-kit's generated a11y ids identical on server and client. */
    id: string;
    /** Rows in display order. */
    items: readonly T[];
    getId: (item: T) => SortableId;
    /** Human name of a row, read out by the screen-reader announcements and the grip's label. */
    getLabel: (item: T) => string;
    /** Commits a drop: the full id list in its new order plus the move that produced it. */
    onReorder: (ids: SortableId[], move: SortableMove) => void;
    /**
     * Refuses a drop before it commits (e.g. a row may not leave its group). A refused drop snaps
     * back like a cancel. Return a message to announce why; `true` accepts.
     */
    canMove?: (move: SortableMove) => true | string;
    /** Locks every row (no drag, inert grips) — e.g. while the order is saving. */
    disabled?: boolean;
    /**
     * The floating preview of the dragged row. `source` is the row element that was picked up, so
     * a table row can copy its cell widths into the preview.
     */
    renderOverlay: (item: T, source: HTMLElement | null) => ReactNode;
    /**
     * `list` (default): one column, the lifted row restricted to the vertical axis and siblings
     * gliding out of its way. `grid`: tiles in rows (a gallery). The preview moves freely, siblings
     * hold still, and the tile under it shows {@link SortableItemState.dropIndicator} (an insertion
     * bar on the side the dragged tile will land), which stays honest when tiles differ in size.
     */
    layout?: "list" | "grid";
    children: ReactNode;
}

interface SortableListContextValue {
    listId: string;
    disabled: boolean;
    labelOf: (id: SortableId) => string;
}

const SortableListContext = createContext<SortableListContextValue | null>(null);

function useSortableListContext(): SortableListContextValue {
    const value = useContext(SortableListContext);
    if (value === null) throw new Error("Sortable items must render inside <SortableList>.");
    return value;
}

/** Only the axis the list moves along; the preview never drifts sideways (which also makes RTL a non-issue). */
const MODIFIERS = [restrictToVerticalAxis];
const GRID_MODIFIERS: typeof MODIFIERS = [];

/** Grid tiles hold still while dragging; the drop indicator on the hovered tile shows where it lands. */
const holdStillStrategy: SortingStrategy = () => null;

/**
 * The lifted row floats above dialogs (`--z-modal` 1400) and menus (`--z-popover` 1500) — a list
 * inside a dialog must still show its preview — but under toasts (`--z-toast` 1700).
 */
const OVERLAY_Z_INDEX = 1600;

const DROP_ANIMATION: DropAnimation = {
    duration: 180,
    easing: "cubic-bezier(0.2, 0, 0, 1)",
    sideEffects: defaultDropAnimationSideEffects({ styles: { active: { opacity: "0.35" } } }),
};

/**
 * The one drag-and-drop ordering primitive of the admin. Every operator-orderable list (payment
 * methods, tax rates, a zone's shipping methods, attribute terms, …) renders through it — there is
 * never a numeric "order" field.
 *
 * - **Pointer, touch and keyboard.** Mouse drags start after 4px, touch after a 150ms press (so the
 *   page still scrolls), and the grip is a real button: Space/Enter picks the row up, ↑/↓ move it,
 *   Space/Enter drops, Escape cancels. Announcements are localized (fa/en).
 * - **Whole-row preview.** While dragging, the row's slot stays as a faded placeholder and a
 *   lifted copy follows the pointer in a portal (so dialogs and scroll containers never clip it),
 *   restricted to the vertical axis; siblings glide out of the way. Near a scroll edge the list
 *   auto-scrolls.
 * - **Controlled.** It never owns the order: `onReorder` hands the caller the next id list, which
 *   usually feeds {@link useSortableOrder} (settle-then-persist, rollback on failure).
 *
 * Rows use {@link useSortableItem} (or {@link SortableItem}) and put a {@link SortableHandle} in
 * them; only the handle starts a drag, so buttons and links inside the row keep working.
 */
export function SortableList<T>({
    id,
    items,
    getId,
    getLabel,
    onReorder,
    canMove,
    disabled = false,
    renderOverlay,
    layout = "list",
    children,
}: SortableListProps<T>) {
    const t = useTranslations("Sortable");
    const ids = useMemo(() => items.map(getId), [items, getId]);
    const [activeId, setActiveId] = useState<SortableId | null>(null);
    const [source, setSource] = useState<HTMLElement | null>(null);

    const sensors = useSensors(
        useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
        useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
        useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
    );

    const labelOf = useCallback(
        (target: SortableId) => {
            const item = items.find((candidate) => getId(candidate) === target);
            return item === undefined ? String(target) : getLabel(item);
        },
        [items, getId, getLabel],
    );
    const positionOf = useCallback((target: UniqueIdentifier) => ids.indexOf(target) + 1, [ids]);

    const moveFor = useCallback(
        (active: UniqueIdentifier, over: UniqueIdentifier | undefined): SortableMove | null => {
            if (over === undefined || active === over) return null;
            const from = ids.indexOf(active);
            const to = ids.indexOf(over);
            return from === -1 || to === -1 ? null : { id: active, from, to };
        },
        [ids],
    );

    const onDragStart = useCallback(
        ({ active }: DragStartEvent) => {
            setActiveId(active.id);
            setSource(document.querySelector<HTMLElement>(`[data-sortable-id="${CSS_ESCAPE(sortableDomId(id, active.id))}"]`));
        },
        [id],
    );

    const onDragEnd = useCallback(
        ({ active, over }: DragEndEvent) => {
            setActiveId(null);
            const move = moveFor(active.id, over?.id);
            if (move === null) return;
            if (canMove !== undefined && canMove(move) !== true) return;
            onReorder(arrayMove(ids, move.from, move.to), move);
        },
        [moveFor, canMove, onReorder, ids],
    );

    const onDragCancel = useCallback(() => setActiveId(null), []);

    const count = ids.length;
    const accessibility = useMemo<{
        announcements: Announcements;
        screenReaderInstructions: ScreenReaderInstructions;
        container?: Element;
    }>(
        () => ({
            screenReaderInstructions: { draggable: t("instructions") },
            /**
             * The hidden instructions + live region render in `<body>`, never inline: a sortable
             * `<tbody>` would otherwise get a `<div>` inside `<table>` (invalid DOM, hydration error).
             */
            container: typeof document === "undefined" ? undefined : document.body,
            announcements: {
                onDragStart: ({ active }) => t("pickedUp", { item: labelOf(active.id), position: positionOf(active.id), count }),
                onDragOver: ({ active, over }) =>
                    over === null ? undefined : t("movedTo", { item: labelOf(active.id), position: positionOf(over.id), count }),
                onDragEnd: ({ active, over }) => {
                    if (over === null) return t("cancelled", { item: labelOf(active.id), position: positionOf(active.id) });
                    const move = moveFor(active.id, over.id);
                    const verdict = move === null || canMove === undefined ? true : canMove(move);
                    if (verdict !== true) return verdict;
                    return t("dropped", { item: labelOf(active.id), position: positionOf(over.id), count });
                },
                onDragCancel: ({ active }) => t("cancelled", { item: labelOf(active.id), position: positionOf(active.id) }),
            },
        }),
        [t, labelOf, positionOf, count, moveFor, canMove],
    );

    const context = useMemo<SortableListContextValue>(() => ({ listId: id, disabled, labelOf }), [id, disabled, labelOf]);
    const activeItem = activeId === null ? undefined : items.find((item) => getId(item) === activeId);

    return (
        <SortableListContext.Provider value={context}>
            <DndContext
                id={id}
                sensors={sensors}
                collisionDetection={closestCenter}
                modifiers={layout === "grid" ? GRID_MODIFIERS : MODIFIERS}
                accessibility={accessibility}
                onDragStart={onDragStart}
                onDragEnd={onDragEnd}
                onDragCancel={onDragCancel}
            >
                <SortableContext
                    items={ids}
                    strategy={layout === "grid" ? holdStillStrategy : verticalListSortingStrategy}
                    disabled={disabled}
                >
                    {children}
                </SortableContext>
                {typeof document === "undefined"
                    ? null
                    : createPortal(
                          <DragOverlay
                              dropAnimation={DROP_ANIMATION}
                              modifiers={layout === "grid" ? GRID_MODIFIERS : MODIFIERS}
                              zIndex={OVERLAY_Z_INDEX}
                          >
                              {activeItem === undefined ? null : (
                                  <div className="cursor-grabbing rounded-md shadow-lg ring-1 ring-border">
                                      {renderOverlay(activeItem, source)}
                                  </div>
                              )}
                          </DragOverlay>,
                          document.body,
                      )}
            </DndContext>
        </SortableListContext.Provider>
    );
}

/** DOM id of a row — namespaced by list, since a table and its phone cards render the same ids. */
function sortableDomId(listId: string, id: UniqueIdentifier): string {
    return `${listId}:${String(id)}`;
}

/** `CSS.escape` where available (every browser + jsdom); ids here are numeric or slug-like anyway. */
function CSS_ESCAPE(value: string): string {
    return typeof globalThis.CSS?.escape === "function" ? globalThis.CSS.escape(value) : value.replace(/"/g, '\\"');
}

/** Props a row spreads onto its {@link SortableHandle}. */
export type SortableHandleProps = Pick<
    ButtonHTMLAttributes<HTMLButtonElement>,
    | "onKeyDown"
    | "onPointerDown"
    | "onMouseDown"
    | "onTouchStart"
    | "role"
    | "tabIndex"
    | "aria-describedby"
    | "aria-roledescription"
> & {
    ref: (node: HTMLElement | null) => void;
    label: string;
    disabled: boolean;
};

export interface SortableItemState {
    /** Attach to the row element (`<tr>`, `<li>`, `<div>`). */
    setNodeRef: (node: HTMLElement | null) => void;
    /** Transform + transition for the row; spread onto its `style`. */
    style: CSSProperties;
    /** True for the row that was picked up (its slot renders as a placeholder). */
    isDragging: boolean;
    /**
     * In a `grid` list, the side of this tile the dragged one will land on while it hovers here
     * (`before` = inline start in reading order, `after` = inline end); `null` otherwise.
     */
    dropIndicator: "before" | "after" | null;
    /** Spread onto `<SortableHandle {...handle} />`. */
    handle: SortableHandleProps;
    /** `data-sortable-id` for the row element — lets the overlay measure the source row. */
    dataAttributes: { "data-sortable-id": string };
}

/** Wires one row of a {@link SortableList}. */
export function useSortableItem(id: SortableId): SortableItemState {
    const { listId, disabled, labelOf } = useSortableListContext();
    const {
        setNodeRef,
        setActivatorNodeRef,
        attributes,
        listeners,
        transform,
        transition,
        isDragging,
        isOver,
        index,
        activeIndex,
    } = useSortable({ id, disabled });
    const dropIndicator = !isOver || isDragging || activeIndex === -1 ? null : activeIndex > index ? "before" : "after";
    return {
        setNodeRef,
        style: {
            transform: CSS.Translate.toString(transform),
            transition,
            position: "relative",
            zIndex: isDragging ? 1 : undefined,
        },
        isDragging,
        dropIndicator,
        handle: {
            ...attributes,
            ...(listeners as Partial<SortableHandleProps>),
            ref: setActivatorNodeRef,
            label: labelOf(id),
            disabled,
        },
        dataAttributes: { "data-sortable-id": sortableDomId(listId, id) },
    };
}

/**
 * The grip that starts a drag (pointer, touch, or Space/Enter from the keyboard). Sits at the
 * row's inline-start edge; `touch-none` keeps a touch drag from scrolling the page.
 */
export function SortableHandle({ ref, label, disabled, className, ...props }: SortableHandleProps & { className?: string }) {
    const t = useTranslations("Sortable");
    return (
        <button
            type="button"
            ref={ref}
            {...props}
            aria-label={t("handle", { item: label })}
            aria-disabled={disabled || undefined}
            tabIndex={disabled ? -1 : 0}
            className={cn(
                "inline-flex size-7 shrink-0 touch-none items-center justify-center rounded-md text-muted-foreground transition-colors",
                "hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                disabled ? "cursor-not-allowed opacity-40" : "cursor-grab active:cursor-grabbing",
                className,
            )}
        >
            <GripVertical className="size-4" aria-hidden="true" />
        </button>
    );
}

export interface SortableItemProps {
    id: SortableId;
    className?: string;
    /** Receives the handle props; render a {@link SortableHandle} somewhere inside. */
    children: (handle: SortableHandleProps, state: { isDragging: boolean }) => ReactNode;
}

/** A `<li>` row for list-shaped (non-table) sortables. Use inside a `<ul>` under {@link SortableList}. */
export function SortableItem({ id, className, children }: SortableItemProps) {
    const { setNodeRef, style, isDragging, handle, dataAttributes } = useSortableItem(id);
    return (
        <li ref={setNodeRef} style={style} {...dataAttributes} className={cn(isDragging && "opacity-35", className)}>
            {children(handle, { isDragging })}
        </li>
    );
}
