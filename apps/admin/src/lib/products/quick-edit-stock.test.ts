import { describe, expect, it } from "vitest";

import { type QuickEditStockFields, quickEditStockEdit } from "./quick-edit-stock";

const tracked: QuickEditStockFields = {
    manageStock: true,
    stockQuantity: 5,
    stockStatus: "instock",
    lowStockThreshold: null,
    backorders: "no",
};
const untracked: QuickEditStockFields = { ...tracked, manageStock: false, stockQuantity: null };

describe("quickEditStockEdit", () => {
    it("returns null when no stock field changed", () => {
        expect(quickEditStockEdit(tracked, { ...tracked })).toBeNull();
        expect(quickEditStockEdit(untracked, { ...untracked })).toBeNull();
    });

    it("sends a tracked quantity change and never the status", () => {
        expect(quickEditStockEdit(tracked, { ...tracked, stockQuantity: 0, stockStatus: "instock" })).toEqual({
            variation_id: null,
            stock_quantity: 0,
        });
        /** A status pick on a tracked row is ignored: the server derives it from the quantity. */
        expect(quickEditStockEdit(tracked, { ...tracked, stockStatus: "outofstock" })).toBeNull();
    });

    it("sends backorders and the threshold as row settings while tracked", () => {
        expect(quickEditStockEdit(tracked, { ...tracked, backorders: "notify", lowStockThreshold: 3 })).toEqual({
            variation_id: null,
            backorders: "notify",
            low_stock_threshold: 3,
        });
    });

    it("sends only the owner's status for an untracked row", () => {
        expect(quickEditStockEdit(untracked, { ...untracked, stockStatus: "outofstock", stockQuantity: 9 })).toEqual({
            variation_id: null,
            stock_status: "outofstock",
        });
    });

    it("switching tracking on sends the quantity; switching it off sends the status", () => {
        expect(quickEditStockEdit(untracked, { ...untracked, manageStock: true, stockQuantity: null })).toEqual({
            variation_id: null,
            manage_stock: true,
            stock_quantity: 0,
        });
        expect(quickEditStockEdit(tracked, { ...tracked, manageStock: false, stockStatus: "onbackorder" })).toEqual({
            variation_id: null,
            manage_stock: false,
            stock_status: "onbackorder",
        });
    });
});
