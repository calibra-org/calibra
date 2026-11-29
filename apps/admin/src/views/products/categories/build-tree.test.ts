import { describe, expect, it } from "vitest";

import type { AdminCategory } from "#/lib/types";

import { computeMovePatches, moveCategory, sortIntoDfsOrder, toReorderRequest } from "./build-tree";

function cat(id: number, parentId: number | null, menuOrder: number): AdminCategory {
    return {
        id,
        parentId,
        name: { fa: `c${id}`, en: `c${id}` },
        slug: { fa: `c${id}`, en: `c${id}` },
        productCount: 0,
        imageMediaId: null,
        imageUrl: null,
        menuOrder,
    };
}

/** Tree: 1 (children 3, 4), 2 */
const base = sortIntoDfsOrder([cat(1, null, 0), cat(2, null, 1), cat(3, 1, 0), cat(4, 1, 1)]);

describe("computeMovePatches", () => {
    it("renumbers siblings and patches only the rows whose rank changed", () => {
        const moved = moveCategory(base, 4, 3, "above", 1);
        const { patches } = computeMovePatches(moved, 4);
        expect(patches).toEqual([
            { id: 4, parent_id: 1, menu_order: 0 },
            { id: 3, menu_order: 1 },
        ]);
    });

    it("carries the new parent when a row is re-parented", () => {
        const moved = moveCategory(base, 2, 3, "inside", 3);
        const { patches, rows } = computeMovePatches(moved, 2);
        expect(patches).toEqual([{ id: 2, parent_id: 3, menu_order: 0 }]);
        expect(rows.find((r) => r.id === 2)?.parentId).toBe(3);
    });

    it("promotes a child to the root level", () => {
        const moved = moveCategory(base, 3, 2, "below", null);
        const { patches } = computeMovePatches(moved, 3);
        expect(patches).toEqual([{ id: 3, parent_id: null, menu_order: 2 }]);
    });

    it("stamps menuOrder so a follow-up drag diffs against the new state", () => {
        const first = computeMovePatches(moveCategory(base, 4, 3, "above", 1), 4);
        const second = computeMovePatches(first.rows, 4);
        expect(second.patches).toEqual([{ id: 4, parent_id: 1, menu_order: 0 }]);
    });

    it("returns no patches for an unknown id", () => {
        expect(computeMovePatches(base, 99)).toEqual({ patches: [], rows: base });
    });
});

describe("toReorderRequest", () => {
    it("sends the dragged row's new sibling list in order", () => {
        const moved = moveCategory(base, 4, 3, "above", 1);
        expect(toReorderRequest(moved, 4)).toEqual({ parent_id: 1, ids: [4, 3] });
    });

    it("includes a re-parented row under its new parent", () => {
        const moved = moveCategory(base, 3, 2, "below", null);
        expect(toReorderRequest(moved, 3)).toEqual({ parent_id: null, ids: [1, 2, 3] });
    });

    it("returns null for an unknown id", () => {
        expect(toReorderRequest(base, 99)).toBeNull();
    });
});
