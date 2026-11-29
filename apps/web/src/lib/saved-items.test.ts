import assert from "node:assert/strict";
import { test } from "node:test";

import { savedPriceChange, savedRowState } from "#/lib/saved-items";

const row = { price: 1000, current_price: 1000, quantity: 2, stock_status: "in_stock", max_quantity: null, purchasable: true };

test("savedRowState reads the API's live fields", () => {
    assert.deepEqual(savedRowState(row), { kind: "ready" });
    assert.deepEqual(savedRowState({ ...row, stock_status: "out_of_stock", purchasable: false }), { kind: "outOfStock" });
    assert.deepEqual(savedRowState({ ...row, purchasable: false }), { kind: "unavailable" });
    assert.deepEqual(savedRowState({ ...row, max_quantity: 1 }), { kind: "fewerLeft", available: 1 });
    assert.deepEqual(savedRowState({ ...row, max_quantity: 0 }), { kind: "outOfStock" });
    assert.deepEqual(savedRowState({ ...row, max_quantity: 2 }), { kind: "ready" });
});

test("savedPriceChange reports only a real difference", () => {
    assert.equal(savedPriceChange(row), null);
    assert.equal(savedPriceChange({ price: null, current_price: 900 }), null);
    assert.deepEqual(savedPriceChange({ price: 1000, current_price: 900 }), { from: 1000, to: 900 });
});
