import { POST_GRID_MAX } from "@raayti/composer/post";
import { describe, expect, it } from "vitest";

import {
    gridHasRoom,
    parseProductIdsData,
    productGridProblem,
    readCardLayout,
    readGridColumns,
    readGridLimit,
    readGridSource,
    readId,
    readProductIds,
} from "./product-grid-model";

describe("product block attributes", () => {
    it("reads ids from numbers and copied strings", () => {
        expect(readId(7)).toBe(7);
        expect(readId("7")).toBe(7);
        expect(readId("7a")).toBeNull();
        expect(readId(0)).toBeNull();
        expect(readId(1.5)).toBeNull();
        expect(readId(null)).toBeNull();
    });

    it("falls back to the defaults for enums and the limit", () => {
        expect(readCardLayout("compact")).toBe("compact");
        expect(readCardLayout("tall")).toBe("horizontal");
        expect(readGridSource("collection")).toBe("collection");
        expect(readGridSource("tag")).toBe("manual");
        expect(readGridColumns("4")).toBe(4);
        expect(readGridColumns(5)).toBe(3);
        expect(readGridLimit(8)).toBe(8);
        expect(readGridLimit("2")).toBe(2);
        expect(readGridLimit(9)).toBe(4);
        expect(readGridLimit(1)).toBe(4);
    });

    it("keeps hand-picked ids once each, up to the cap", () => {
        expect(readProductIds([3, 3, 1, -1, "2", 5])).toEqual([3, 1, 5]);
        expect(readProductIds(Array.from({ length: 12 }, (_, index) => index + 1))).toHaveLength(POST_GRID_MAX);
        expect(readProductIds(undefined)).toEqual([]);
        expect(parseProductIdsData("[4,4,5]")).toEqual([4, 5]);
        expect(parseProductIdsData("x")).toEqual([]);
    });
});

describe("productGridProblem", () => {
    it.each([
        [{ source: "manual", productIds: [1], collectionId: null }, "tooFew"],
        [{ source: "manual", productIds: [1, 2], collectionId: null }, null],
        [{ source: "collection", productIds: [], collectionId: null }, "noCollection"],
        [{ source: "collection", productIds: [], collectionId: 9 }, null],
    ] as const)("%o → %s", (grid, expected) => {
        expect(productGridProblem(grid)).toBe(expected);
    });

    it("has room until the cap", () => {
        expect(gridHasRoom([1, 2, 3])).toBe(true);
        expect(gridHasRoom(Array.from({ length: POST_GRID_MAX }, (_, index) => index))).toBe(false);
    });
});
