import { describe, expect, it } from "vitest";

import type { AdminCategory } from "#/lib/types";

import { sumSubtreeProducts } from "./build-tree";

function cat(id: number, parentId: number | null, productCount: number): AdminCategory {
    return {
        id,
        parentId,
        name: { fa: `c${id}`, en: `c${id}` },
        slug: { fa: `c${id}`, en: `c${id}` },
        productCount,
        imageMediaId: null,
        imageUrl: null,
        menuOrder: 0,
    };
}

describe("sumSubtreeProducts", () => {
    it("rolls each category's products up through its descendants", () => {
        const totals = sumSubtreeProducts([cat(1, null, 2), cat(2, 1, 3), cat(3, 2, 4), cat(4, null, 0)]);
        expect(Object.fromEntries(totals)).toEqual({ 1: 9, 2: 7, 3: 4, 4: 0 });
    });
});
