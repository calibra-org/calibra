import { describe, expect, it } from "vitest";

import {
    collectSubtreeIds,
    depthOf,
    type FlatTreeRow,
    flattenTree,
    keyboardProjection,
    moveTreeNode,
    projectDrop,
    reorderRequestFor,
    sortIntoDfsOrder,
    subtreeHeight,
    toReorderRequest,
    type TreeNode,
    treeRowKeyAction,
} from "./tree-model";

interface Node extends TreeNode {
    name: string;
}

const node = (id: number, parentId: number | null): Node => ({ id, parentId, name: `n${id}` });

/** Tree: 1 (children 3, 4 (child 5)), 2 — given out of order to check the DFS sort. */
const base = sortIntoDfsOrder([node(5, 4), node(1, null), node(2, null), node(3, 1), node(4, 1)]);

const ids = (rows: readonly { id: number }[]) => rows.map((row) => row.id);
const flatIds = (rows: readonly FlatTreeRow<Node>[]) => rows.map((row) => `${row.item.id}@${row.depth}`);

describe("sortIntoDfsOrder / flattenTree", () => {
    it("puts every parent before its children and keeps sibling order", () => {
        expect(ids(base)).toEqual([1, 3, 4, 5, 2]);
    });

    it("flattens with depth, descendant counts and collapsed subtrees skipped", () => {
        const all = flattenTree(base, null);
        expect(flatIds(all)).toEqual(["1@0", "3@1", "4@1", "5@2", "2@0"]);
        expect(all[0]?.descendantCount).toBe(3);
        expect(all[0]?.parentChain).toEqual([]);
        expect(all[3]?.parentChain).toEqual([1, 4]);
        expect(flatIds(flattenTree(base, new Set([1])))).toEqual(["1@0", "3@1", "4@1", "2@0"]);
        expect(flatIds(flattenTree(base, new Set()))).toEqual(["1@0", "2@0"]);
    });

    it("measures subtrees and depth", () => {
        expect([...collectSubtreeIds(base, 1)].sort()).toEqual([1, 3, 4, 5]);
        expect(subtreeHeight(base, 1)).toBe(2);
        expect(subtreeHeight(base, 2)).toBe(0);
        expect(depthOf(base, 5)).toBe(2);
        expect(depthOf(base, 2)).toBe(0);
    });
});

describe("moveTreeNode + toReorderRequest", () => {
    it("reorders among siblings and sends the parent's new child list", () => {
        const moved = moveTreeNode(base, 4, 3, "above", 1);
        expect(toReorderRequest(moved, 4)).toEqual({ parent_id: 1, ids: [4, 3] });
    });

    it("re-parents a row as the last child of the target", () => {
        const moved = moveTreeNode(base, 2, 3, "inside", 3);
        expect(moved.find((row) => row.id === 2)?.parentId).toBe(3);
        expect(toReorderRequest(moved, 2)).toEqual({ parent_id: 3, ids: [2] });
    });

    it("promotes a child to the top level", () => {
        const moved = moveTreeNode(base, 3, 2, "below", null);
        expect(toReorderRequest(moved, 3)).toEqual({ parent_id: null, ids: [1, 2, 3] });
    });

    it("keeps a moved row's descendants under it", () => {
        const moved = moveTreeNode(base, 4, 2, "inside", 2);
        expect(flatIds(flattenTree(moved, null))).toEqual(["1@0", "3@1", "2@0", "4@1", "5@2"]);
    });

    it("returns null for an unknown id", () => {
        expect(toReorderRequest(base, 99)).toBeNull();
    });

    it("writes nothing for a move that changes nothing", () => {
        const same = moveTreeNode(base, 3, 4, "above", 1);
        expect(reorderRequestFor(base, same, 3)).toBeNull();
        const moved = moveTreeNode(base, 3, 4, "below", 1);
        expect(reorderRequestFor(base, moved, 3)).toEqual({ parent_id: 1, ids: [4, 3] });
    });
});

describe("projectDrop", () => {
    const flat = flattenTree(base, null);
    const args = (overrides: Partial<Parameters<typeof projectDrop<Node>>[0]>) => ({
        flatRows: flat,
        activeId: 2,
        overId: 3,
        positionInRow: 0.2,
        nestOffset: 0,
        nestThreshold: 100,
        movingSubtree: new Set([2]),
        maxDepth: 5,
        ...overrides,
    });

    it("drops above or below by the cursor's height in the row", () => {
        expect(projectDrop(args({}))).toEqual({ kind: "above", parentId: 1, depth: 1, targetId: 3 });
        expect(projectDrop(args({ positionInRow: 0.8 }))).toEqual({ kind: "below", parentId: 1, depth: 1, targetId: 3 });
    });

    it("nests once the sideways offset passes the threshold", () => {
        expect(projectDrop(args({ nestOffset: 120 }))).toEqual({ kind: "inside", parentId: 3, depth: 2, targetId: 3 });
    });

    it("refuses a self-drop and a drop into its own subtree", () => {
        expect(projectDrop(args({ overId: 2 }))).toBeNull();
        expect(projectDrop(args({ activeId: 1, overId: 5, movingSubtree: new Set([1, 3, 4, 5]) }))).toBeNull();
    });

    it("keeps the moving subtree within the depth limit", () => {
        /** 4 (with child 5) moved inside 3 would put 5 at depth 3: a 3-level tree refuses to nest it. */
        const deep = args({ activeId: 4, movingSubtree: new Set([4, 5]), activeHeight: 1, nestOffset: 120, maxDepth: 2 });
        expect(projectDrop(deep)).toEqual({ kind: "above", parentId: 1, depth: 1, targetId: 3 });
        /** Beside a depth-2 row the same subtree does not fit at all. */
        expect(projectDrop({ ...deep, overId: 5, activeId: 1, movingSubtree: new Set([1]), activeHeight: 1 })).toBeNull();
        /** A leaf nests where the limit allows. */
        expect(projectDrop(args({ nestOffset: 120, maxDepth: 2 }))?.kind).toBe("inside");
        expect(projectDrop(args({ overId: 5, nestOffset: 120, maxDepth: 2 }))?.kind).toBe("above");
    });
});

describe("keyboard", () => {
    it("moves among siblings", () => {
        expect(keyboardProjection(base, 4, "up", 5)).toEqual({ kind: "above", targetId: 3, parentId: 1, depth: 1 });
        expect(keyboardProjection(base, 3, "down", 5)).toEqual({ kind: "below", targetId: 4, parentId: 1, depth: 1 });
        expect(keyboardProjection(base, 3, "up", 5)).toBeNull();
        expect(keyboardProjection(base, 2, "down", 5)).toBeNull();
    });

    it("indents under the previous sibling within the depth limit, and outdents after the parent", () => {
        expect(keyboardProjection(base, 2, "indent", 5)).toEqual({ kind: "inside", targetId: 1, parentId: 1, depth: 1 });
        expect(keyboardProjection(base, 4, "indent", 2)).toBeNull();
        expect(keyboardProjection(base, 4, "indent", 3)).toEqual({ kind: "inside", targetId: 3, parentId: 3, depth: 2 });
        expect(keyboardProjection(base, 1, "indent", 5)).toBeNull();
        expect(keyboardProjection(base, 5, "outdent", 5)).toEqual({ kind: "below", targetId: 4, parentId: 1, depth: 1 });
        expect(keyboardProjection(base, 2, "outdent", 5)).toBeNull();
    });

    it("applies a keyboard move like a drop", () => {
        const drop = keyboardProjection(base, 5, "outdent", 5);
        if (drop === null) throw new Error("expected a move");
        const moved = moveTreeNode(base, 5, drop.targetId, drop.kind, drop.parentId);
        expect(toReorderRequest(moved, 5)).toEqual({ parent_id: 1, ids: [3, 4, 5] });
    });

    const key = (k: string, mods: { altKey?: boolean; shiftKey?: boolean; ctrlKey?: boolean } = {}) => ({
        key: k,
        altKey: false,
        shiftKey: false,
        ...mods,
    });
    const parent = { hasChildren: true, isExpanded: false };

    it.each([
        ["ltr", "ArrowRight", "indent"],
        ["ltr", "ArrowLeft", "outdent"],
        ["rtl", "ArrowLeft", "indent"],
        ["rtl", "ArrowRight", "outdent"],
    ] as const)("%s Alt+Shift+%s moves %s", (direction, k, move) => {
        expect(treeRowKeyAction(key(k, { altKey: true, shiftKey: true }), direction, parent)).toEqual({ type: "move", move });
    });

    it("maps the tree keys and ignores the rest", () => {
        expect(treeRowKeyAction(key("ArrowUp", { altKey: true, shiftKey: true }), "rtl", parent)).toEqual({
            type: "move",
            move: "up",
        });
        expect(treeRowKeyAction(key("Enter"), "rtl", parent)).toEqual({ type: "select" });
        expect(treeRowKeyAction(key("ArrowLeft"), "rtl", parent)).toEqual({ type: "expand" });
        expect(treeRowKeyAction(key("ArrowRight"), "rtl", { hasChildren: true, isExpanded: true })).toEqual({
            type: "collapse",
        });
        expect(treeRowKeyAction(key("ArrowLeft"), "rtl", { hasChildren: false, isExpanded: false })).toBeNull();
        expect(treeRowKeyAction(key("ArrowUp", { altKey: true }), "rtl", parent)).toBeNull();
        expect(treeRowKeyAction(key("ArrowUp", { altKey: true, shiftKey: true, ctrlKey: true }), "rtl", parent)).toBeNull();
    });
});
