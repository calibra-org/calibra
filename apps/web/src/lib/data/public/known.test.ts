import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { hasTaxonomyValues, isKnownListQuery, type KnownTaxonomy } from "./known";
import { LOCAL_ONLY_TAG } from "./tags";

const TAXONOMY: KnownTaxonomy = {
    categories: [
        { id: 3, slug: "phones" },
        { id: 4, slug: "laptops" },
    ],
    brands: [{ id: 9, slug: "samsung" }],
    attributes: [{ attribute: { code: "color" }, terms: [{ slug: "red" }, { slug: "blue" }] }],
};

describe("isKnownListQuery (security review finding 1: no shared entry per random filter value)", () => {
    for (const [label, query, ok] of [
        ["no taxonomy values", {}, true],
        ["a known category slug", { category: "phones" }, true],
        ["a known category id", { category: "4" }, true],
        ["a known brand + attribute term", { brand: "samsung", attribute: "color", attribute_term: "red" }, true],
        ["an unknown category slug", { category: "x7f3" }, false],
        ["an unknown category id", { category: 77 }, false],
        ["an unknown brand", { brand: "random-brand" }, false],
        ["an unknown attribute", { attribute: "size", attribute_term: "red" }, false],
        ["an unknown term", { attribute: "color", attribute_term: "green" }, false],
        ["an attribute without a term", { attribute: "color" }, false],
        ["any tag (never checked, never shared)", { tag: "sale" }, false],
        ["a known category with an unknown brand", { category: "phones", brand: "nope" }, false],
    ] as const) {
        it(`${label} → ${ok ? "shared" : "live"}`, () => {
            assert.equal(isKnownListQuery(query, TAXONOMY), ok);
        });
    }

    it("needs the taxonomy only when a value is present", () => {
        assert.equal(hasTaxonomyValues({}), false);
        assert.equal(hasTaxonomyValues({ brand: "x" }), true);
        assert.equal(hasTaxonomyValues({ attribute_term: "x" }), true);
    });

    it("the local-only tag matches the one the cache handlers check", () => {
        const handler = readFileSync(new URL("../../../../cache/quota.mjs", import.meta.url), "utf8");
        assert.ok(handler.includes(`export const LOCAL_ONLY_TAG = "${LOCAL_ONLY_TAG}";`));
    });
});
