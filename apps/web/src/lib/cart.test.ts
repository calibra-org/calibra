import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
    cartBlockers,
    cartItemCount,
    clampQuantity,
    clampToLimit,
    rankRelated,
    lineIssues,
    lineLimit,
    snapshotLabels,
    totalRows,
    UNCAPPED_LIMIT,
} from "#/lib/cart";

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

describe("lineLimit / clampToLimit", () => {
    it("uses the API's live cap, else the uncapped default", () => {
        assert.equal(lineLimit({ max_quantity: 3 }), 3);
        assert.equal(lineLimit({ max_quantity: null }), UNCAPPED_LIMIT);
        assert.equal(lineLimit({}), UNCAPPED_LIMIT);
        assert.equal(lineLimit({ max_quantity: 5000 }), UNCAPPED_LIMIT);
    });

    it("keeps a stepper value inside 1 … cap", () => {
        assert.equal(clampToLimit(5, { max_quantity: 3 }), 3);
        assert.equal(clampToLimit(0, { max_quantity: 3 }), 1);
        assert.equal(clampToLimit(2.9, { max_quantity: 3 }), 2);
        assert.equal(clampToLimit(Number.NaN, { max_quantity: 3 }), 1);
        assert.equal(clampToLimit(4, { max_quantity: 0 }), 1);
    });
});

describe("lineIssues", () => {
    const base = {
        quantity: 2,
        price: 1000,
        max_quantity: null,
        current_price: 1000,
        purchasable: true,
        stock_status: "in_stock",
    };

    it("a healthy line has no issues", () => {
        assert.deepEqual(lineIssues(base), []);
    });

    it("sold out wins over everything else", () => {
        assert.deepEqual(lineIssues({ ...base, stock_status: "out_of_stock", purchasable: false, current_price: 9 }), [
            { kind: "outOfStock" },
        ]);
        assert.deepEqual(lineIssues({ ...base, max_quantity: 0 }), [{ kind: "outOfStock" }]);
    });

    it("an unpublished product is unavailable", () => {
        assert.deepEqual(lineIssues({ ...base, purchasable: false }), [{ kind: "unavailable" }]);
    });

    it("flags more units than are left, and a repriced line", () => {
        assert.deepEqual(lineIssues({ ...base, quantity: 5, max_quantity: 3, current_price: 1200 }), [
            { kind: "overStock", available: 3 },
            { kind: "priceChanged", from: 1000, to: 1200 },
        ]);
    });

    it("exactly at the cap is fine; older API payloads without live fields are fine", () => {
        assert.deepEqual(lineIssues({ ...base, quantity: 3, max_quantity: 3 }), []);
        assert.deepEqual(lineIssues({ quantity: 4, price: 1000 }), []);
    });

    it("cartBlockers lists only the lines with issues", () => {
        const lines = [base, { ...base, purchasable: false }];
        assert.deepEqual(
            cartBlockers(lines).map((entry) => entry.issues[0]!.kind),
            ["unavailable"],
        );
    });
});

describe("rankRelated", () => {
    it("ranks ids related to more cart products first and keeps first-seen order on ties", () => {
        assert.deepEqual(
            rankRelated(
                [
                    [5, 6, 7],
                    [7, 8],
                    [8, 7],
                ],
                new Set(),
                10,
            ),
            [7, 8, 5, 6],
        );
    });
    it("drops ids already in the cart and honours the limit", () => {
        assert.deepEqual(rankRelated([[1, 2, 3, 4]], new Set([2]), 2), [1, 3]);
    });
    it("returns nothing for no related lists", () => {
        assert.deepEqual(rankRelated([], new Set(), 5), []);
    });
});
