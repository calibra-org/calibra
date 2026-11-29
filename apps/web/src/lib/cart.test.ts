import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { cartItemCount, clampQuantity, snapshotLabels, totalRows } from "#/lib/cart";
import { apiError, apiErrorMessage } from "#/lib/errors";

describe("cartItemCount", () => {
    it("sums quantities and tolerates a missing cart", () => {
        assert.equal(cartItemCount({ items: [{ quantity: 2 }, { quantity: 3 }] }), 5);
        assert.equal(cartItemCount(null), 0);
    });
});

describe("clampQuantity", () => {
    it("keeps the quantity inside 1…99", () => {
        assert.equal(clampQuantity(0), 1);
        assert.equal(clampQuantity(250), 99);
        assert.equal(clampQuantity(3.7), 3);
        assert.equal(clampQuantity(Number.NaN), 1);
    });

    it("caps sold-individually products at one", () => {
        assert.equal(clampQuantity(4, true), 1);
    });
});

describe("snapshotLabels", () => {
    it("reads flat and {name,value} snapshot entries, skipping the rest", () => {
        assert.deepEqual(snapshotLabels({ Color: "Red", size: { name: "Size", value: "M" }, nested: { a: 1 } }), [
            "Color: Red",
            "Size: M",
        ]);
        assert.deepEqual(snapshotLabels(null), []);
    });
});

describe("totalRows", () => {
    const totals = {
        items_total: 1_000_000,
        shipping_total: 200_000,
        discount_total: 100_000,
        discount_tax_total: 10_000,
        tax_total: 90_000,
        grand_total: 1_180_000,
    };

    it("lists the API's totals and the rows add up to its grand total", () => {
        const rows = totalRows(totals, { showShipping: true });
        assert.deepEqual(
            rows.map((row) => row.key),
            ["subtotal", "discount", "shipping", "tax", "total"],
        );
        const sum = rows.filter((row) => row.key !== "total").reduce((acc, row) => acc + row.amount, 0);
        assert.equal(sum, totals.grand_total);
    });

    it("hides zero discount/tax rows and shipping when not applicable", () => {
        const rows = totalRows({ ...totals, discount_total: 0, discount_tax_total: 0, tax_total: 0 }, { showShipping: false });
        assert.deepEqual(
            rows.map((row) => row.key),
            ["subtotal", "total"],
        );
    });
});

describe("apiError", () => {
    it("reads the errors envelope a BackendError carries", () => {
        const error = { status: 422, body: { errors: [{ message: "کد تخفیف نامعتبر است", code: "E_COUPON_NOT_FOUND" }] } };
        assert.deepEqual(apiError(error), {
            status: 422,
            code: "E_COUPON_NOT_FOUND",
            message: "کد تخفیف نامعتبر است",
            field: null,
        });
    });

    it("reads a bare message body and falls back when there is nothing usable", () => {
        assert.equal(
            apiErrorMessage({ status: 409, body: { message: "Price changed", code: "E_PRICE_CHANGED" } }, "x"),
            "Price changed",
        );
        assert.equal(apiErrorMessage(new Error("network"), "Something went wrong"), "Something went wrong");
    });
});
