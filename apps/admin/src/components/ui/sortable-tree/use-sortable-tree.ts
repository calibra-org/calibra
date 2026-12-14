"use client";

import type { DragEndEvent, DragMoveEvent, DragStartEvent } from "@dnd-kit/core";
import { useCallback, useMemo, useState } from "react";

import {
    collectSubtreeIds,
    type DropProjection,
    type FlatTreeRow,
    flattenTree,
    keyboardProjection,
    moveTreeNode,
    NEST_HORIZONTAL_RATIO,
    projectDrop,
    reorderRequestFor,
    sortIntoDfsOrder,
    subtreeHeight,
    type TreeKeyboardMove,
    type TreeNode,
    type TreeReorderRequest,
} from "./tree-model";

export interface UseSortableTreeArgs<T extends TreeNode> {
    initialRows: readonly T[];
    /**
     * Document direction: under RTL a drag toward the deeper indent is a negative `delta.x`, so the
     * sign is flipped before the projection (which never knows about writing direction).
     */
    direction: "ltr" | "rtl";
    /** The deepest 0-based depth a row may have (a 3-level tree passes 2). */
    maxDepth: number;
    /**
     * Persists a move: the moved row's (new) parent and that parent's full child list in order. A
     * rejected promise puts the tree back as it was before the move. Never called for a move that
     * changes nothing. Omit for a purely local tree.
     */
    onMove?: (request: TreeReorderRequest) => Promise<unknown>;
    /**
     * The server's rows, when the host keeps them in a query: each new array (a refetch after a
     * save elsewhere, the tree a reorder answers) replaces the local rows, keeping the expand state.
     * Pass a stable reference (TanStack Query's structural sharing keeps one). Omit to seed once.
     */
    serverRows?: readonly T[];
}

export interface SortableTreeApi<T extends TreeNode> {
    rows: T[];
    flatRows: FlatTreeRow<T>[];
    /** The visible rows while a drag is in flight, with the moving row's descendants hidden. */
    flatRowsForDrag: FlatTreeRow<T>[];
    activeId: number | null;
    activeRow: FlatTreeRow<T> | null;
    projection: DropProjection | null;
    /** The moving row's projected depth, so its indent follows the cursor. */
    activeProjectedDepth: number | null;
    expanded: Set<number>;
    toggleExpand: (id: number) => void;
    expandAll: () => void;
    collapseAll: () => void;
    upsert: (row: T) => void;
    remove: (id: number) => void;
    setRows: (rows: T[]) => void;
    /** A keyboard move (Alt+Shift + arrows); `false` when it cannot happen. */
    moveByKeyboard: (id: number, move: TreeKeyboardMove) => boolean;
    onDragStart: (event: DragStartEvent) => void;
    onDragMove: (event: DragMoveEvent) => void;
    onDragEnd: (event: DragEndEvent) => void;
    onDragCancel: () => void;
}

/**
 * Owns a drag-and-drop tree's state: the rows (DFS order, sibling rank = array order), expand /
 * collapse, the active drag and its projected drop. A drop or a keyboard move rearranges the rows
 * at once and persists one reorder write; a rejected write rolls back.
 *
 * The projection is computed in `onDragMove` and stored with a structural equality check, so React
 * re-renders only when the drop target actually changes between frames.
 */
export function useSortableTree<T extends TreeNode>({
    initialRows,
    direction,
    maxDepth,
    onMove,
    serverRows,
}: UseSortableTreeArgs<T>): SortableTreeApi<T> {
    const [rows, setRows] = useState<T[]>(() => sortIntoDfsOrder(serverRows ?? initialRows));
    const [expanded, setExpanded] = useState<Set<number>>(() => topLevelIds(serverRows ?? initialRows));
    const [seenServerRows, setSeenServerRows] = useState(serverRows);
    /**
     * React's "adjust state while rendering": a new server snapshot replaces the rows before paint.
     * The first snapshot (the query was still loading at mount) also opens the top level, as a seed would.
     */
    if (serverRows !== undefined && serverRows !== seenServerRows) {
        if (seenServerRows === undefined) setExpanded(topLevelIds(serverRows));
        setSeenServerRows(serverRows);
        setRows(sortIntoDfsOrder(serverRows));
    }
    const [activeId, setActiveId] = useState<number | null>(null);
    const [projection, setProjection] = useState<DropProjection | null>(null);

    const flatRows = useMemo(() => flattenTree(rows, expanded), [rows, expanded]);
    const movingSubtree = useMemo(() => (activeId === null ? null : collectSubtreeIds(rows, activeId)), [activeId, rows]);
    const activeHeight = useMemo(() => (activeId === null ? 0 : subtreeHeight(rows, activeId)), [activeId, rows]);

    /** The active row stays (dimmed) so its siblings animate around it; only its descendants hide. */
    const flatRowsForDrag = useMemo(() => {
        if (movingSubtree === null) return flatRows;
        return flatRows.filter((row) => row.item.id === activeId || !movingSubtree.has(row.item.id));
    }, [flatRows, movingSubtree, activeId]);

    const activeRow = useMemo(
        () => (activeId === null ? null : (flatRows.find((row) => row.item.id === activeId) ?? null)),
        [activeId, flatRows],
    );

    const toggleExpand = useCallback((id: number) => {
        setExpanded((current) => {
            const next = new Set(current);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }, []);

    const expandAll = useCallback(() => setExpanded(new Set(rows.map((row) => row.id))), [rows]);
    const collapseAll = useCallback(() => setExpanded(new Set()), []);

    const upsert = useCallback((row: T) => {
        setRows((current) => {
            const index = current.findIndex((candidate) => candidate.id === row.id);
            if (index === -1) return sortIntoDfsOrder([...current, row]);
            const next = current.slice();
            next[index] = row;
            return next;
        });
    }, []);

    const remove = useCallback((id: number) => setRows((current) => current.filter((row) => row.id !== id)), []);

    const expandOne = useCallback((id: number) => {
        setExpanded((current) => {
            if (current.has(id)) return current;
            const next = new Set(current);
            next.add(id);
            return next;
        });
    }, []);

    /** Apply a projection locally, then persist it; a rejected write restores the rows from before. */
    const commit = useCallback(
        (movedId: number, drop: DropProjection) => {
            const previous = rows;
            const next = sortIntoDfsOrder(moveTreeNode(previous, movedId, drop.targetId, drop.kind, drop.parentId));
            const request = reorderRequestFor(previous, next, movedId);
            if (request === null) return;
            setRows(next);
            if (drop.kind === "inside") expandOne(drop.targetId);
            if (onMove !== undefined) onMove(request).catch(() => setRows(previous));
        },
        [rows, onMove, expandOne],
    );

    const moveByKeyboard = useCallback(
        (id: number, move: TreeKeyboardMove) => {
            const drop = keyboardProjection(rows, id, move, maxDepth);
            if (drop === null) return false;
            commit(id, drop);
            return true;
        },
        [rows, maxDepth, commit],
    );

    const onDragStart = useCallback((event: DragStartEvent) => {
        const id = Number(event.active.id);
        if (!Number.isFinite(id)) return;
        setActiveId(id);
        setProjection(null);
        if (typeof document !== "undefined") document.body.style.cursor = "grabbing";
    }, []);

    const onDragMove = useCallback(
        (event: DragMoveEvent) => {
            if (event.over === null || activeId === null || movingSubtree === null) return;
            const activator = event.activatorEvent as PointerEvent;
            if (typeof activator.clientY !== "number") return;
            const pointerY = activator.clientY + event.delta.y;
            const rect = event.over.rect;
            const overId = Number(event.over.id);
            if (!Number.isFinite(overId)) return;
            const next = projectDrop({
                flatRows: flatRowsForDrag,
                activeId,
                overId,
                positionInRow: (pointerY - rect.top) / rect.height,
                nestOffset: direction === "rtl" ? -event.delta.x : event.delta.x,
                /** Scales with the hovered row, so the gesture stays proportional on narrow and wide trees. */
                nestThreshold: rect.width * NEST_HORIZONTAL_RATIO,
                movingSubtree,
                maxDepth,
                activeHeight,
            });
            setProjection((prev) => (projectionsEqual(prev, next) ? prev : next));
        },
        [activeId, movingSubtree, flatRowsForDrag, direction, maxDepth, activeHeight],
    );

    const resetDrag = useCallback(() => {
        setActiveId(null);
        setProjection(null);
        if (typeof document !== "undefined") document.body.style.cursor = "";
    }, []);

    const onDragEnd = useCallback(
        (event: DragEndEvent) => {
            const draggedId = Number(event.active.id);
            const drop = projection;
            resetDrag();
            if (!Number.isFinite(draggedId) || drop === null) return;
            commit(draggedId, drop);
        },
        [projection, resetDrag, commit],
    );

    return {
        rows,
        flatRows,
        flatRowsForDrag,
        activeId,
        activeRow,
        projection,
        activeProjectedDepth: projection?.depth ?? null,
        expanded,
        toggleExpand,
        expandAll,
        collapseAll,
        upsert,
        remove,
        setRows,
        moveByKeyboard,
        onDragStart,
        onDragMove,
        onDragEnd,
        onDragCancel: resetDrag,
    };
}

/** The top-level ids: the first paint shows the first level of children. */
function topLevelIds(rows: readonly TreeNode[]): Set<number> {
    const ids = new Set<number>();
    for (const row of rows) if (row.parentId === null) ids.add(row.id);
    return ids;
}

/** Two projections are equal when everything the renderer reads is. */
function projectionsEqual(a: DropProjection | null, b: DropProjection | null): boolean {
    if (a === b) return true;
    if (a === null || b === null) return false;
    return a.kind === b.kind && a.targetId === b.targetId && a.parentId === b.parentId && a.depth === b.depth;
}
