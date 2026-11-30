import assert from "node:assert/strict";
import { test } from "node:test";

import { effectiveSort, listingDesign, type ListingDesignSource, sortChange, withDefaultSort } from "./design-settings";

const design = (settings: Record<string, unknown> | undefined): ListingDesignSource => ({
    document: { pages: settings ? { listing: { settings } } : {} },
});

test("the default design keeps today's listing (shop order, standard cards)", () => {
    assert.deepEqual(listingDesign(design({ default_sort: "default", card_style: "standard" })), {
        defaultSort: null,
        cardStyle: "standard",
    });
    assert.deepEqual(listingDesign(design(undefined)), { defaultSort: null, cardStyle: "standard" });
});

test("a merchant's sort and card style are read; unknown values fall back", () => {
    assert.deepEqual(listingDesign(design({ default_sort: "newest", card_style: "list" })), {
        defaultSort: "newest",
        cardStyle: "list",
    });
    assert.deepEqual(listingDesign(design({ default_sort: "random", card_style: "huge" })), {
        defaultSort: null,
        cardStyle: "standard",
    });
});

test("the default sort applies only when the URL has none", () => {
    assert.deepEqual(withDefaultSort({}, "newest"), { sort: "newest" });
    assert.deepEqual(withDefaultSort({ sort: "price_asc" }, "newest"), { sort: "price_asc" });
    assert.deepEqual(withDefaultSort({ sort: "default" }, "newest"), { sort: "default" });
    assert.deepEqual(withDefaultSort({ brand: "x" }, null), { brand: "x" });
});

test("the sort in effect: URL first, explicit shop order, else the default", () => {
    assert.equal(effectiveSort({}, "newest"), "newest");
    assert.equal(effectiveSort({}, null), null);
    assert.equal(effectiveSort({ sort: "default" }, "newest"), null);
    assert.equal(effectiveSort({ sort: "discount" }, "newest"), "discount");
});

test("picking a sort keeps URLs short and makes the shop order explicit over a default", () => {
    assert.equal(sortChange("newest", "newest"), null);
    assert.equal(sortChange(null, null), null);
    assert.equal(sortChange(null, "newest"), "default");
    assert.equal(sortChange("price_desc", "newest"), "price_desc");
    assert.equal(sortChange("price_desc", null), "price_desc");
});
