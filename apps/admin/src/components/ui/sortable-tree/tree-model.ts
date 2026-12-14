import { arrayMove } from "@dnd-kit/sortable";

/**
 * The pure core of the drag-and-drop tree (`SortableTree`): ordering, flattening, the drop
 * projection, the move itself, the depth limit, the keyboard moves and the one reorder write a drop
 * needs. Entity-neutral: any record with an `id` and a `parentId` (product categories, post
 * categories). No React; `tree-model.test.ts` covers it.
 *
 * Sibling rank is encoded by array order: rows are kept in DFS pre-order, a move splices the row to
 * its new place and the flatten pass orders siblings by their relative position in the array.
 */

/** The shape every tree row needs. */
export interface TreeNode {
    id: number;
    parentId: number | null;
}

/** One visible row: the record plus where it sits in the tree. */
export interface FlatTreeRow<T extends TreeNode> {
    item: T;
    /** 0-based nesting level. */
    depth: number;
    /** Ancestor ids, root first. */
    parentChain: number[];
    hasChildren: boolean;
    /** Children + grandchildren + …, for the "n nested" hint and the delete copy. */
    descendantCount: number;
    /** The row's children render below it. The expand state lives in the view, so a refetch never wipes it. */
    isExpanded: boolean;
}

/** Where a drop (or a keyboard move) puts the moving row. */
export interface DropProjection {
    /** The parent after the drop; `null` for the top level. */
    parentId: number | null;
    /** The 0-based depth the row will live at. */
    depth: number;
    /**
     * `above` / `below`: a sibling of the target, just before or after it; `inside`: the target's
     * last child.
     */
    kind: "above" | "below" | "inside";
    /** The row the drop is anchored to. */
    targetId: number;
}

/** The one write a drop needs: the (new) parent of the moved row and that parent's full child list in order. */
export interface TreeReorderRequest {
    parent_id: number | null;
    ids: number[];
}

/** A keyboard move: among the siblings, or one level in (under the previous sibling) or out. */
export type TreeKeyboardMove = "up" | "down" | "indent" | "outdent";

/** Pixels of horizontal indent per depth level. */
export const TREE_INDENT_PX = 22;

/**
 * Share of the hovered row's width the cursor must travel toward the deeper side before a drop
 * nests instead of reordering. A clearly intentional sideways gesture (≈ 200 px on a 600 px row),
 * so drifting sideways while reordering never nests by accident.
 */
export const NEST_HORIZONTAL_RATIO = 0.33;

function childrenByParent<T extends TreeNode>(rows: readonly T[]): Map<number | null, T[]> {
    const byParent = new Map<number | null, T[]>();
    for (const row of rows) {
        const bucket = byParent.get(row.parentId);
        if (bucket === undefined) byParent.set(row.parentId, [row]);
        else bucket.push(row);
    }
    return byParent;
}

/**
 * The rows in DFS pre-order, siblings in their current order. Run once on the loaded rows so the
 * drag math has a stable index space.
 */
export function sortIntoDfsOrder<T extends TreeNode>(rows: readonly T[]): T[] {
    const byParent = childrenByParent(rows);
    const out: T[] = [];
    const walk = (parentId: number | null) => {
        for (const child of byParent.get(parentId) ?? []) {
            out.push(child);
            walk(child.id);
        }
    };
    walk(null);
    return out;
}

/**
 * The visible rows in tree order with their depth. Siblings keep their order in `rows` (no implicit
 * sort: a drag-to-reorder must stick). Subtrees of collapsed rows are skipped; `expandedIds = null`
 * shows every row (a search, a picker).
 */
export function flattenTree<T extends TreeNode>(rows: readonly T[], expandedIds: ReadonlySet<number> | null): FlatTreeRow<T>[] {
    const byParent = childrenByParent(rows);
    const descendants = new Map<number, number>();
    const countOf = (id: number): number => {
        const cached = descendants.get(id);
        if (cached !== undefined) return cached;
        descendants.set(id, 0);
        let total = 0;
        for (const kid of byParent.get(id) ?? []) total += 1 + countOf(kid.id);
        descendants.set(id, total);
        return total;
    };
    const out: FlatTreeRow<T>[] = [];
    const walk = (parentId: number | null, depth: number, chain: number[]) => {
        for (const child of byParent.get(parentId) ?? []) {
            const kids = byParent.get(child.id) ?? [];
            const expanded = expandedIds === null ? true : expandedIds.has(child.id);
            out.push({
                item: child,
                depth,
                parentChain: chain,
                hasChildren: kids.length > 0,
                descendantCount: countOf(child.id),
                isExpanded: expanded,
            });
            if (expanded && kids.length > 0) walk(child.id, depth + 1, [...chain, child.id]);
        }
    };
    walk(null, 0, []);
    return out;
}

/** `nodeId` and every descendant: hidden while it drags, and never a valid new parent (no cycles). */
export function collectSubtreeIds<T extends TreeNode>(rows: readonly T[], nodeId: number): Set<number> {
    const byParent = childrenByParent(rows);
    const out = new Set<number>([nodeId]);
    const stack = [nodeId];
    while (stack.length > 0) {
        const current = stack.pop();
        if (current === undefined) continue;
        for (const kid of byParent.get(current) ?? []) {
            if (out.has(kid.id)) continue;
            out.add(kid.id);
            stack.push(kid.id);
        }
    }
    return out;
}

/** How many levels hang below `nodeId` (0 for a leaf). A move must keep the deepest of them within the limit. */
export function subtreeHeight<T extends TreeNode>(rows: readonly T[], nodeId: number): number {
    const byParent = childrenByParent(rows);
    const seen = new Set<number>();
    const height = (id: number): number => {
        if (seen.has(id)) return 0;
        seen.add(id);
        let best = 0;
        for (const kid of byParent.get(id) ?? []) best = Math.max(best, 1 + height(kid.id));
        return best;
    };
    return height(nodeId);
}

/** The 0-based depth of `nodeId` (cycle-safe; an unknown parent counts as the top level). */
export function depthOf<T extends TreeNode>(rows: readonly T[], nodeId: number): number {
    const byId = new Map(rows.map((row) => [row.id, row]));
    const seen = new Set<number>([nodeId]);
    let depth = 0;
    let parentId = byId.get(nodeId)?.parentId ?? null;
    while (parentId !== null && !seen.has(parentId) && byId.has(parentId)) {
        seen.add(parentId);
        depth += 1;
        parentId = byId.get(parentId)?.parentId ?? null;
    }
    return depth;
}

/**
 * Project a pointer drop from two independent inputs: the cursor's height inside the hovered row
 * decides above / below, and a direction-corrected sideways offset (positive = toward the deeper
 * indent; the caller flips it under RTL) of at least `nestThreshold` nests inside. Vertical =
 * reorder, horizontal = nest.
 *
 * `maxDepth` is the deepest 0-based depth any row may have; `activeHeight` is the levels below the
 * moving row, so its deepest descendant stays within the limit too. `null` for a self-drop, a cycle
 * or a drop past the limit.
 */
export function projectDrop<T extends TreeNode>(args: {
    flatRows: readonly FlatTreeRow<T>[];
    activeId: number;
    overId: number;
    positionInRow: number;
    nestOffset: number;
    nestThreshold: number;
    movingSubtree: ReadonlySet<number>;
    maxDepth: number;
    activeHeight?: number;
}): DropProjection | null {
    const { flatRows, activeId, overId, positionInRow, nestOffset, nestThreshold, movingSubtree, maxDepth } = args;
    const activeHeight = args.activeHeight ?? 0;
    if (overId === activeId) return null;
    const overRow = flatRows.find((row) => row.item.id === overId);
    if (overRow === undefined) return null;

    const canNestInside = overRow.depth + 1 + activeHeight <= maxDepth && !movingSubtree.has(overId);
    const wantsNest = canNestInside && nestOffset >= nestThreshold;
    const clamped = Math.max(0, Math.min(1, positionInRow));

    const projection: DropProjection = wantsNest
        ? { kind: "inside", parentId: overId, depth: overRow.depth + 1, targetId: overId }
        : {
              kind: clamped < 0.5 ? "above" : "below",
              parentId: overRow.item.parentId,
              depth: overRow.depth,
              targetId: overId,
          };

    if (projection.parentId !== null && movingSubtree.has(projection.parentId)) return null;
    if (projection.depth + activeHeight > maxDepth) return null;
    return projection;
}

/**
 * Apply a drop: set the moved row's `parentId` and splice it next to the target (`above` before it,
 * `below` right after it, `inside` at the end of the target's subtree, so it becomes the last
 * child). The moved row's descendants stay where they are in the array and follow it by `parentId`.
 */
export function moveTreeNode<T extends TreeNode>(
    rows: readonly T[],
    activeId: number,
    targetId: number,
    kind: DropProjection["kind"],
    newParentId: number | null,
): T[] {
    const activeIndex = rows.findIndex((row) => row.id === activeId);
    const targetIndex = rows.findIndex((row) => row.id === targetId);
    if (activeIndex === -1 || targetIndex === -1) return rows.slice();

    const updated = rows.slice();
    updated[activeIndex] = { ...updated[activeIndex], parentId: newParentId } as T;

    let insertIndex: number;
    if (kind === "above") {
        insertIndex = targetIndex;
    } else if (kind === "below") {
        insertIndex = targetIndex + 1;
    } else {
        let endIndex = targetIndex + 1;
        const subtree = new Set<number>([targetId]);
        while (endIndex < updated.length) {
            const row = updated[endIndex];
            if (row === undefined || row.parentId === null || !subtree.has(row.parentId)) break;
            subtree.add(row.id);
            endIndex += 1;
        }
        insertIndex = endIndex;
    }

    /** `arrayMove` works in the post-removal index space; step back when the row sat before the insert point. */
    const adjusted = activeIndex < insertIndex ? insertIndex - 1 : insertIndex;
    return arrayMove(updated, activeIndex, adjusted);
}

/** The reorder write for the row's current parent: that parent's full child list, in order. `null` for an unknown id. */
export function toReorderRequest<T extends TreeNode>(rows: readonly T[], draggedId: number): TreeReorderRequest | null {
    const dragged = rows.find((row) => row.id === draggedId);
    if (dragged === undefined) return null;
    return {
        parent_id: dragged.parentId,
        ids: rows.filter((row) => row.parentId === dragged.parentId).map((row) => row.id),
    };
}

/**
 * The write a move needs, or `null` when it changed nothing (same parent, same sibling order), so a
 * drop back onto its own place never reaches the server.
 */
export function reorderRequestFor<T extends TreeNode>(
    before: readonly T[],
    after: readonly T[],
    movedId: number,
): TreeReorderRequest | null {
    const next = toReorderRequest(after, movedId);
    const previous = toReorderRequest(before, movedId);
    if (next === null || previous === null) return next;
    const same =
        next.parent_id === previous.parent_id &&
        next.ids.length === previous.ids.length &&
        next.ids.every((id, index) => previous.ids[index] === id);
    return same ? null : next;
}

/**
 * The drop a keyboard move stands for, or `null` when it cannot happen (the first sibling moving
 * up, a root moving out, an indent past `maxDepth` or with no previous sibling):
 *
 *   - `up` / `down`: swap with the previous / next sibling.
 *   - `indent`: become the last child of the previous sibling.
 *   - `outdent`: become the next sibling of the parent.
 */
export function keyboardProjection<T extends TreeNode>(
    rows: readonly T[],
    id: number,
    move: TreeKeyboardMove,
    maxDepth: number,
): DropProjection | null {
    const row = rows.find((candidate) => candidate.id === id);
    if (row === undefined) return null;
    const siblings = rows.filter((candidate) => candidate.parentId === row.parentId);
    const index = siblings.findIndex((candidate) => candidate.id === id);
    const depth = depthOf(rows, id);
    const height = subtreeHeight(rows, id);

    if (move === "up") {
        const previous = siblings[index - 1];
        return previous === undefined ? null : { kind: "above", targetId: previous.id, parentId: row.parentId, depth };
    }
    if (move === "down") {
        const next = siblings[index + 1];
        return next === undefined ? null : { kind: "below", targetId: next.id, parentId: row.parentId, depth };
    }
    if (move === "indent") {
        const previous = siblings[index - 1];
        if (previous === undefined || depth + 1 + height > maxDepth) return null;
        return { kind: "inside", targetId: previous.id, parentId: previous.id, depth: depth + 1 };
    }
    if (row.parentId === null) return null;
    const parent = rows.find((candidate) => candidate.id === row.parentId);
    if (parent === undefined) return null;
    return { kind: "below", targetId: parent.id, parentId: parent.parentId, depth: Math.max(0, depth - 1) };
}

/** What a key press on a tree row does. */
export type TreeRowKeyAction =
    | { type: "select" }
    | { type: "expand" }
    | { type: "collapse" }
    | { type: "move"; move: TreeKeyboardMove };

/**
 * The tree row's keyboard (WAI-ARIA tree, plus moves): Enter / Space select; the inline-end arrow
 * expands and the inline-start arrow collapses (mirrored under RTL); Alt+Shift with ↑ / ↓ moves
 * among the siblings and with the inline-end / inline-start arrow moves one level in / out (the
 * post editor's block moves use the same chord). `null` for any other key.
 */
export function treeRowKeyAction(
    event: { key: string; altKey: boolean; shiftKey: boolean; ctrlKey?: boolean; metaKey?: boolean },
    direction: "ltr" | "rtl",
    row: { hasChildren: boolean; isExpanded: boolean },
): TreeRowKeyAction | null {
    if (event.ctrlKey === true || event.metaKey === true) return null;
    const inline = inlineSide(event.key, direction);
    if (event.altKey && event.shiftKey) {
        if (event.key === "ArrowUp") return { type: "move", move: "up" };
        if (event.key === "ArrowDown") return { type: "move", move: "down" };
        if (inline === "end") return { type: "move", move: "indent" };
        if (inline === "start") return { type: "move", move: "outdent" };
        return null;
    }
    if (event.altKey || event.shiftKey) return null;
    if (event.key === "Enter" || event.key === " ") return { type: "select" };
    if (inline === "end" && row.hasChildren && !row.isExpanded) return { type: "expand" };
    if (inline === "start" && row.hasChildren && row.isExpanded) return { type: "collapse" };
    return null;
}

function inlineSide(key: string, direction: "ltr" | "rtl"): "start" | "end" | null {
    if (key === "ArrowRight") return direction === "rtl" ? "start" : "end";
    if (key === "ArrowLeft") return direction === "rtl" ? "end" : "start";
    return null;
}
