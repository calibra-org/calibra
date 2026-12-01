import { describe, expect, it } from "vitest";

import type { AdminInventoryItem } from "#/lib/queries/product-stock";

import { inventoryEdits } from "./stock-alerts-card";

function row(overrides: Partial<AdminInventoryItem>): AdminInventoryItem {
    return {
        id: 1,
        variation_id: null,
        stock_quantity: 0,
        manage_stock: true,
        backorders: "no",
        stock_status: "outofstock",
        low_stock_threshold: null,
        ...overrides,
    };
}

describe("inventoryEdits", () => {
    it("sends a changed quantity for a tracked row and never its status", () => {
        const edits = inventoryEdits([row({ id: 1, variation_id: 9 })], { 1: "4" }, { 1: "instock" });
        expect(edits).toEqual([{ variation_id: 9, stock_quantity: 4 }]);
    });

    it("sends a changed status for an untracked row and never a quantity", () => {
        const untracked = row({ id: 2, manage_stock: false, stock_status: "instock" });
        expect(inventoryEdits([untracked], { 2: "7" }, { 2: "outofstock" })).toEqual([
            { variation_id: null, stock_status: "outofstock" },
        ]);
    });

    it("skips unchanged drafts and clamps negative quantities to zero", () => {
        const tracked = row({ id: 3, stock_quantity: 5 });
        expect(inventoryEdits([tracked], { 3: "5" }, {})).toEqual([]);
        expect(inventoryEdits([row({ id: 4, stock_quantity: 2 })], { 4: "-3" }, {})).toEqual([
            { variation_id: null, stock_quantity: 0 },
        ]);
        expect(
            inventoryEdits([row({ id: 5, manage_stock: false, stock_status: "onbackorder" })], {}, { 5: "onbackorder" }),
        ).toEqual([]);
    });
});
