"use client";

import { closestCenter, DndContext, DragOverlay, KeyboardSensor, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useDirection } from "@raayti/panel-kit/direction-provider";
import { useTranslations } from "next-intl";
import {
    type CSSProperties,
    type KeyboardEvent,
    type MouseEvent,
    type PointerEvent,
    type ReactNode,
    useId,
    useMemo,
} from "react";

import { ArrowDownToLine, ArrowUpToLine, ChevronDown, ChevronRight, CornerDownRight, FolderTree, GripVertical } from "#/icons";
import { cn } from "#/lib/utils";

import { type DropProjection, type FlatTreeRow, TREE_INDENT_PX, type TreeNode, treeRowKeyAction } from "./tree-model";
import type { SortableTreeApi } from "./use-sortable-tree";

/** What a row renderer gets besides the row. */
export interface SortableTreeRowState {
    isActive: boolean;
    isFirst: boolean;
    /** The projected depth while this row drags, else `null`. */
    overrideDepth: number | null;
}

export interface SortableTreeProps<T extends TreeNode> {
    tree: Pick<
        SortableTreeApi<T>,
        | "flatRowsForDrag"
        | "activeId"
        | "activeRow"
        | "projection"
        | "activeProjectedDepth"
        | "onDragMove"
        | "onDragEnd"
        | "onDragCancel"
    > & { onDragStart: SortableTreeApi<T>["onDragStart"] };
    /** The tree's accessible name («درخت دسته‌ها»). */
    label: string;
    /** The row's name in the drop caption and the drag ghost. */
    nameOf: (item: T) => string;
    /** One row, normally a {@link SortableTreeItem}. */
    renderRow: (row: FlatTreeRow<T>, state: SortableTreeRowState) => ReactNode;
    /** Trailing content of the drag ghost (a count). */
    ghostTrailing?: (item: T) => ReactNode;
}

/**
 * A drag-and-drop tree (product categories, post categories). Pointer: drag a row up or down to
 * reorder, sideways toward the deeper indent to nest; a solid ghost follows the cursor with a
 * caption that says what release will do, and the dimmed row in the list animates to its projected
 * indent. Keyboard: Alt+Shift with the arrows moves the focused row (see `treeRowKeyAction`).
 * State lives in `useSortableTree`; the rows are the host's ({@link SortableTreeItem} plus its
 * content).
 */
export function SortableTree<T extends TreeNode>({ tree, label, nameOf, renderRow, ghostTrailing }: SortableTreeProps<T>) {
    const t = useTranslations("Sortable.tree");
    const hintId = useId();
    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
        useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
    );
    const { flatRowsForDrag, activeId, activeRow, projection, activeProjectedDepth } = tree;
    const items = useMemo(() => flatRowsForDrag.map((row) => row.item.id), [flatRowsForDrag]);
    const nameById = (id: number | null) => {
        if (id === null) return null;
        const row = flatRowsForDrag.find((candidate) => candidate.item.id === id);
        return row === undefined ? null : nameOf(row.item);
    };

    return (
        <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragStart={tree.onDragStart}
            onDragMove={tree.onDragMove}
            onDragEnd={tree.onDragEnd}
            onDragCancel={tree.onDragCancel}
        >
            <SortableContext items={items} strategy={verticalListSortingStrategy}>
                <p id={hintId} className="sr-only">
                    {t("keyboardHint")}
                </p>
                <div role="tree" aria-label={label} aria-describedby={hintId} className="flex flex-col gap-0.5">
                    {flatRowsForDrag.map((row, index) => {
                        const isActive = activeId === row.item.id;
                        return renderRow(row, {
                            isActive,
                            isFirst: index === 0,
                            overrideDepth: isActive ? activeProjectedDepth : null,
                        });
                    })}
                </div>
            </SortableContext>

            <DragOverlay dropAnimation={null}>
                {activeRow !== null ? (
                    <TreeDragGhost
                        name={nameOf(activeRow.item)}
                        trailing={ghostTrailing?.(activeRow.item)}
                        projection={projection}
                        parentName={nameById(projection?.parentId ?? null)}
                        targetName={nameById(projection?.targetId ?? null)}
                    />
                ) : null}
            </DragOverlay>
        </DndContext>
    );
}

function captionFor(
    t: ReturnType<typeof useTranslations<"Sortable.tree">>,
    projection: DropProjection | null,
    parentName: string | null,
    targetName: string | null,
): string {
    const kind = projection?.kind ?? null;
    if (kind === "inside" && parentName !== null) return t("dropCaption.inside", { name: parentName });
    if (kind === "above" && targetName !== null) return t("dropCaption.above", { name: targetName });
    if (kind === "below" && targetName !== null) return t("dropCaption.below", { name: targetName });
    return t("dropCaption.dragHint");
}

/** The card that follows the cursor, with a caption beneath it naming what release will do. */
function TreeDragGhost({
    name,
    trailing,
    projection,
    parentName,
    targetName,
}: {
    name: string;
    trailing: ReactNode;
    projection: DropProjection | null;
    parentName: string | null;
    targetName: string | null;
}) {
    const t = useTranslations("Sortable.tree");
    const kind = projection?.kind ?? null;
    const sibling = kind === "above" || kind === "below";
    return (
        <div className="pointer-events-none flex w-fit max-w-md flex-col items-start gap-2">
            <div
                className={cn(
                    "flex h-11 min-w-72 items-center gap-2 rounded-md border border-drag-indicator bg-card px-3 shadow-popover",
                    kind === null && "border-border",
                    sibling && "border-input",
                )}
            >
                <FolderTree className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="truncate font-medium text-foreground text-ui">{name}</span>
                {trailing !== undefined ? <span className="ms-auto">{trailing}</span> : null}
            </div>
            <div
                className={cn(
                    "flex items-center gap-2 rounded-full px-3 py-1 font-medium text-meta shadow-md",
                    kind === "inside" && "bg-drag-indicator text-drag-indicator-foreground",
                    sibling && "bg-foreground text-background",
                    kind === null && "bg-muted-foreground text-background",
                )}
            >
                <CaptionIcon kind={kind} />
                <span>{captionFor(t, projection, parentName, targetName)}</span>
            </div>
        </div>
    );
}

function CaptionIcon({ kind }: { kind: DropProjection["kind"] | null }) {
    if (kind === "inside") return <CornerDownRight className="size-3.5" data-rtl-flip aria-hidden="true" />;
    if (kind === "above") return <ArrowUpToLine className="size-3.5" aria-hidden="true" />;
    if (kind === "below") return <ArrowDownToLine className="size-3.5" aria-hidden="true" />;
    return <FolderTree className="size-3.5" aria-hidden="true" />;
}

export interface SortableTreeItemProps<T extends TreeNode> {
    row: FlatTreeRow<T>;
    state: SortableTreeRowState;
    isSelected: boolean;
    /** A bulk checkbox is on: the row gets the same quiet selection tint. */
    isChecked?: boolean;
    onSelect: (id: number) => void;
    onToggleExpand: (id: number) => void;
    /** Alt+Shift + arrows; returns `false` when the move cannot happen. Omit for a tree that cannot be reordered from the keyboard. */
    onMove?: SortableTreeApi<T>["moveByKeyboard"];
    /** Before the grip (a bulk checkbox). */
    leading?: ReactNode;
    /** After the chevron: thumbnail, name, counts, actions. */
    children: ReactNode;
}

/**
 * One tree row: the whole row is the drag activator (an 8px distance keeps clicks working), with a
 * grip cue, the expand chevron, guide rails per ancestor and a hairline above every row but the
 * first. Controls inside `children` call {@link stopTreePointer} on pointer down so they never
 * start a drag. Selection is the `bg-selected` tint, never a ring (design-system §4.6).
 */
export function SortableTreeItem<T extends TreeNode>({
    row,
    state,
    isSelected,
    isChecked = false,
    onSelect,
    onToggleExpand,
    onMove,
    leading,
    children,
}: SortableTreeItemProps<T>) {
    const t = useTranslations("Sortable.tree");
    const direction = useDirection();
    const { setNodeRef, attributes, listeners, transform, transition } = useSortable({ id: row.item.id });
    const { isActive, isFirst, overrideDepth } = state;
    const depth = overrideDepth ?? row.depth;
    const style: CSSProperties = { transform: CSS.Translate.toString(transform), transition };

    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        const action = treeRowKeyAction(event, direction, row);
        if (action === null) return;
        event.preventDefault();
        if (action.type === "select") onSelect(row.item.id);
        else if (action.type === "move") {
            if (onMove === undefined) return;
            const target = event.currentTarget;
            if (onMove(row.item.id, action.move)) requestAnimationFrame(() => focusTreeItem(target, row.item.id));
        } else onToggleExpand(row.item.id);
    };

    const onChevron = (event: MouseEvent) => {
        event.stopPropagation();
        onToggleExpand(row.item.id);
    };

    return (
        <div
            ref={setNodeRef}
            style={style}
            className={cn("group relative touch-none transition-transform", isActive && "pointer-events-none opacity-40")}
            {...attributes}
            {...listeners}
        >
            <TreeRails depth={row.depth} />
            {!isFirst && (
                <span
                    aria-hidden="true"
                    className="pointer-events-none absolute start-3 end-3 h-px bg-border-subtle"
                    style={{ top: "-1px" }}
                />
            )}
            <div
                role="treeitem"
                aria-level={row.depth + 1}
                aria-expanded={row.hasChildren ? row.isExpanded : undefined}
                aria-selected={isSelected}
                data-tree-id={row.item.id}
                tabIndex={0}
                onClick={() => onSelect(row.item.id)}
                onKeyDown={onKeyDown}
                className={cn(
                    "flex h-11 items-center gap-2 rounded-md border-2 border-transparent bg-transparent pe-2 transition-[padding,background] duration-150 hover:duration-0",
                    "outline-none hover:bg-accent focus-visible:border-ring",
                    (isSelected || isChecked) && !isActive && "bg-selected hover:bg-selected",
                )}
                style={{ paddingInlineStart: `${depth * TREE_INDENT_PX + 8}px` }}
            >
                {leading}
                <span
                    aria-hidden="true"
                    className={cn(
                        "flex size-5 shrink-0 cursor-grab items-center justify-center rounded-md text-faint opacity-0 transition-opacity pointer-coarse:opacity-100",
                        "group-focus-within:opacity-100 group-hover:opacity-100",
                        isActive && "cursor-grabbing opacity-100",
                    )}
                >
                    <GripVertical className="size-3.5" aria-hidden="true" />
                </span>
                <button
                    type="button"
                    onClick={onChevron}
                    onPointerDown={stopTreePointer}
                    aria-label={row.isExpanded ? t("collapse") : t("expand")}
                    className={cn(
                        "flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors pointer-coarse:size-8",
                        "hover:bg-accent hover:text-foreground",
                        row.hasChildren ? "opacity-100" : "pointer-events-none opacity-0",
                    )}
                >
                    {/** Two icons rather than a rotation: under RTL a flip composed with a rotation points the wrong way. */}
                    {row.isExpanded ? (
                        <ChevronDown className="size-3.5" aria-hidden="true" />
                    ) : (
                        <ChevronRight className="size-3.5" data-rtl-flip aria-hidden="true" />
                    )}
                </button>
                {children}
            </div>
        </div>
    );
}

/** Pointer down on a control inside a row: keeps the row's drag listener from starting a drag. */
export function stopTreePointer(event: PointerEvent) {
    event.stopPropagation();
}

/** After a keyboard move the row re-renders elsewhere; put focus back on it. */
function focusTreeItem(from: HTMLElement, id: number) {
    const tree = from.closest('[role="tree"]');
    const item = tree?.querySelector<HTMLElement>(`[data-tree-id="${id}"]`);
    item?.focus();
}

/** One thin guide line per ancestor, positioned with `insetInlineStart` so it flips under RTL. */
function TreeRails({ depth }: { depth: number }) {
    if (depth === 0) return null;
    const rails = Array.from({ length: depth }, (_, index) => index);
    return (
        <div className="pointer-events-none absolute inset-y-0 start-0 select-none" aria-hidden="true">
            {rails.map((index) => (
                <span
                    key={index}
                    className="absolute top-0 h-full w-px bg-border-subtle"
                    style={{ insetInlineStart: `${index * TREE_INDENT_PX + 18}px` }}
                />
            ))}
            <span
                className="absolute top-1/2 h-px w-2.5 bg-border-subtle"
                style={{ insetInlineStart: `${(depth - 1) * TREE_INDENT_PX + 18}px` }}
            />
        </div>
    );
}
