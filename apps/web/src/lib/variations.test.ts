import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
    availableTerms,
    findVariation,
    initialSelection,
    resolvePurchase,
    variationAxes,
    type VariationLike,
} from "#/lib/variations";

const COLOR = 1;
const SIZE = 2;
const RED = 10;
const BLUE = 11;
const S = 20;
const M = 21;

const links = [
    { attribute_id: SIZE, position: 1, used_for_variation: true, term_ids: [S, M] },
    { attribute_id: COLOR, position: 0, used_for_variation: true, term_ids: [RED, BLUE] },
    { attribute_id: 3, position: 2, used_for_variation: false, term_ids: [30] },
];

const variations: VariationLike[] = [
    {
        id: 100,
        attribute_pins: [
            { attribute_id: COLOR, term_id: RED },
            { attribute_id: SIZE, term_id: S },
        ],
        stock_status: "in_stock",
    },
    {
        id: 101,
        attribute_pins: [
            { attribute_id: COLOR, term_id: RED },
            { attribute_id: SIZE, term_id: M },
        ],
        stock_status: "out_of_stock",
    },
    { id: 102, attribute_pins: [{ attribute_id: COLOR, term_id: BLUE }], stock_status: "in_stock" },
];

describe("variationAxes", () => {
    it("keeps only variation attributes, in the shop's order", () => {
        assert.deepEqual(
            variationAxes(links).map((axis) => axis.attribute_id),
            [COLOR, SIZE],
        );
    });
});

describe("findVariation", () => {
    const axes = variationAxes(links);

    it("is null until every axis is chosen", () => {
        assert.equal(findVariation(variations, axes, { [COLOR]: RED }), null);
    });

    it("resolves an exact pin match", () => {
        assert.equal(findVariation(variations, axes, { [COLOR]: RED, [SIZE]: S })?.id, 100);
    });

    it("treats a missing pin as 'any value'", () => {
        assert.equal(findVariation(variations, axes, { [COLOR]: BLUE, [SIZE]: M })?.id, 102);
    });
});

describe("availableTerms", () => {
    const axes = variationAxes(links);
    const size = axes.find((axis) => axis.attribute_id === SIZE)!;

    it("greys out a term whose only variation is out of stock", () => {
        assert.deepEqual([...availableTerms(variations, size, { [COLOR]: RED })], [S]);
    });

    it("keeps every term reachable through an 'any' variation", () => {
        assert.deepEqual([...availableTerms(variations, size, { [COLOR]: BLUE })], [S, M]);
    });
});

describe("initialSelection", () => {
    it("pre-selects single-term axes only", () => {
        assert.deepEqual(
            initialSelection([
                { attribute_id: 1, position: 0, used_for_variation: true, term_ids: [5] },
                { attribute_id: 2, position: 1, used_for_variation: true, term_ids: [6, 7] },
            ]),
            { 1: 5 },
        );
    });
});

describe("resolvePurchase", () => {
    const axes = variationAxes(links);
    const priced = [
        { ...variations[0]!, regular_price: 1000, effective_price: 800, on_sale: true },
        { ...variations[1]!, regular_price: 1000, effective_price: 1000, on_sale: false },
        { ...variations[2]!, regular_price: 1200, effective_price: 1200, on_sale: false },
    ];
    const product = {
        type: "variable",
        regular_price: 900,
        effective_price: 900,
        on_sale: false,
        stock_status: "in_stock" as const,
    };

    it("waits for every choice and shows the product's price meanwhile", () => {
        const state = resolvePurchase(product, axes, priced, { [COLOR]: RED });
        assert.equal(state.needsChoice, true);
        assert.deepEqual(state.missing, [SIZE]);
        assert.equal(state.stock, null);
        assert.equal(state.effective, 900);
        assert.equal(state.canBuy, false);
    });

    it("follows the resolved variation's price, sale flag and stock", () => {
        const state = resolvePurchase(product, axes, priced, { [COLOR]: RED, [SIZE]: S });
        assert.equal(state.variation?.id, 100);
        assert.deepEqual([state.effective, state.regular, state.onSale, state.canBuy], [800, 1000, true, true]);
    });

    it("refuses a sold-out variation", () => {
        const state = resolvePurchase(product, axes, priced, { [COLOR]: RED, [SIZE]: M });
        assert.equal(state.stock, "out_of_stock");
        assert.equal(state.canBuy, false);
    });

    it("uses the product itself for simple products", () => {
        const simple = {
            type: "simple",
            regular_price: 500,
            effective_price: 500,
            on_sale: false,
            stock_status: "out_of_stock" as const,
        };
        const state = resolvePurchase(simple, [], [], {});
        assert.deepEqual([state.variation, state.needsChoice, state.stock, state.canBuy], [null, false, "out_of_stock", false]);
    });
});
