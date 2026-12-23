import assert from "node:assert/strict";
import { test } from "node:test";

import type { CardProduct } from "#/lib/client/card-product";

import { cardShapes, RAIL_CARDS_SHOWN } from "./shapes";

const product = (fields: Partial<CardProduct>) => ({ on_sale: false, stock_status: "in_stock", ...fields }) as CardProduct;
const plain = product({});
const timed = product({ on_sale: true, sale_ends_at: "2030-01-01T00:00:00Z" });
const capped = product({
    on_sale: true,
    deal: { ends_at: "2030-01-01T00:00:00Z", sold_percent: 40 } as CardProduct["deal"],
});

test("a card's shape names the rows it carries", () => {
    assert.deepEqual(cardShapes([plain, timed, capped]), [{}, { countdown: true }, { countdown: true, sold: true }]);
});

test("the deals band draws no per-card countdown", () => {
    assert.deepEqual(cardShapes([timed, capped], { countdowns: false }), [{}, { sold: true }]);
});

test("an ended sale window or a sold-out deal adds no row", () => {
    assert.deepEqual(cardShapes([product({ sale_ends_at: "2030-01-01T00:00:00Z" })]), [{}]);
    assert.deepEqual(cardShapes([{ ...capped, stock_status: "out_of_stock" } as CardProduct], { countdowns: false }), [{}]);
});

test("a tallest card past the edge still sets the rail's height", () => {
    const row = [...Array.from({ length: RAIL_CARDS_SHOWN + 2 }, () => plain), timed];
    const shapes = cardShapes(row);
    assert.equal(shapes.length, RAIL_CARDS_SHOWN + 1);
    assert.deepEqual(shapes.at(-1), { countdown: true });
    assert.equal(cardShapes([timed, ...row]).length, RAIL_CARDS_SHOWN);
});
