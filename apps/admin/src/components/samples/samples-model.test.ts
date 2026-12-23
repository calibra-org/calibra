import { describe, expect, it } from "vitest";

import { hasSamples, joinParts, keptCount, sampleParts, showsSampleNotice } from "./samples-model";

const NONE = { products: 0, orders: 0, customers: 0, categories: 0 };

describe("samples", () => {
    it("has some while any kind is left, an empty sample category included", () => {
        expect(hasSamples(undefined)).toBe(false);
        expect(hasSamples(NONE)).toBe(false);
        expect(hasSamples({ ...NONE, categories: 1 })).toBe(true);
    });

    it("names only what is there, products first", () => {
        expect(sampleParts({ products: 8, orders: 0, customers: 4, categories: 2 })).toEqual([
            { part: "products", count: 8 },
            { part: "categories", count: 2 },
            { part: "customers", count: 4 },
        ]);
    });

    it("joins them the Persian way, with no comma before «و»", () => {
        expect(joinParts(["۸ محصول", "۷ سفارش", "۴ مشتری"], "fa")).toMatch(/^۸ محصول،\u200f? ۷ سفارش و ۴ مشتری$/);
        expect(joinParts(["۸ محصول", "۷ سفارش"], "fa")).toBe("۸ محصول و ۷ سفارش");
        expect(joinParts(["۸ محصول"], "fa")).toBe("۸ محصول");
    });

    it("marks a list by its own count, or by its rows for a member who cannot read the counts", () => {
        expect(showsSampleNotice({ ...NONE, products: 8 }, "orders", [])).toBe(false);
        expect(showsSampleNotice({ ...NONE, orders: 7 }, "orders", [])).toBe(true);
        expect(showsSampleNotice(undefined, "orders", [{ isSample: false }, { isSample: true }])).toBe(true);
        expect(showsSampleNotice(undefined, "orders", [{}])).toBe(false);
    });

    it("counts what the removal had to keep", () => {
        expect(keptCount({ kept: { products: 1, categories: 2 } })).toBe(3);
    });
});
