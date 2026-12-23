import assert from "node:assert/strict";
import { test } from "node:test";

import { cardRows } from "./card-rows";

type Card = Parameters<typeof cardRows>[0];
const card = (fields: Partial<Card> = {}): Card => ({ on_sale: false, sale_ends_at: null, stock_status: "in_stock", ...fields });
const deal = { ends_at: "2030-01-01T00:00:00Z", sold_percent: 72 } as NonNullable<Card["deal"]>;

test("a plain product keeps no optional row", () => {
    assert.deepEqual(cardRows(card()), { rating: false, countdown: false, sold: false });
});

test("a rating row needs an average and at least one review", () => {
    assert.equal(cardRows(card({ rating_average: 4.5, review_count: 3 })).rating, true);
    assert.equal(cardRows(card({ rating_average: 4.5, review_count: 0 })).rating, false);
});

test("a countdown needs a live sale with an end, not a leftover sale window", () => {
    assert.equal(cardRows(card({ on_sale: true, sale_ends_at: "2030-01-01T00:00:00Z" })).countdown, true);
    assert.equal(cardRows(card({ on_sale: true })).countdown, false);
    assert.equal(cardRows(card({ sale_ends_at: "2030-01-01T00:00:00Z" })).countdown, false);
});

test("a sold-out deal shows no meter", () => {
    assert.equal(cardRows(card({ on_sale: true, deal })).sold, true);
    assert.equal(cardRows(card({ on_sale: true, deal, stock_status: "out_of_stock" })).sold, false);
});
