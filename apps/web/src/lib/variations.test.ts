import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { availableTerms, findVariation, initialSelection, variationAxes, type VariationLike } from "#/lib/variations";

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
