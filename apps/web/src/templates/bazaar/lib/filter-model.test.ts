import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { catalogHref } from "#/lib/catalog-query";
import {
    activeFilterChips,
    activeFilterCount,
    amountLabel,
    currentSort,
    draftChanges,
    draftFromParams,
    isSwatchFacet,
    listingQuery,
    matchBrands,
    niceRound,
    parsePrice,
    priceBuckets,
    priceStep,
} from "#/templates/bazaar/lib/filter-model";

const facets = {
    brands: [
        { value: "samsung", label: "Samsung" },
        { value: "شیائومی", label: "شیائومی" },
    ],
    attributes: [
        {
            code: "color",
            name: "Colour",
            terms: [
                { slug: "black", label: "Black", color: "#000000" },
                { slug: "blue", label: "Blue", color: "#0000ff" },
            ],
        },
        { code: "size", name: "Size", terms: [{ slug: "xl", label: "XL", color: null }] },
    ],
};

describe("filter model: URL ↔ draft", () => {
    it("drafts only narrowing filters, skipping the page's fixed ones", () => {
        const draft = draftFromParams(
            { q: "phone", sort: "newest", page: "3", on_sale: "1", brand: "samsung", min: "100" },
            { on_sale: "1" },
        );
        assert.deepEqual(draft, { brand: "samsung", min: "100" });
    });

    it("applies a draft as a full change set (cleared keys become null), never touching fixed keys", () => {
        const changes = draftChanges({ in_stock: "1", max: "" }, { on_sale: "1" });
        assert.equal(changes.in_stock, "1");
        assert.equal(changes.max, null);
        assert.equal(changes.brand, null);
        assert.equal("on_sale" in changes, false);
    });

    it("round-trips through catalogHref: filters change, query and sort stay, page resets", () => {
        const params = { q: "tv", sort: "price_asc", page: "4", brand: "lg" };
        const href = catalogHref("/search", params, draftChanges({ in_stock: "1" }));
        const url = new URL(href, "https://shop.test");
        assert.equal(url.pathname, "/search");
        assert.equal(url.searchParams.get("q"), "tv");
        assert.equal(url.searchParams.get("sort"), "price_asc");
        assert.equal(url.searchParams.get("in_stock"), "1");
        assert.equal(url.searchParams.has("brand"), false);
        assert.equal(url.searchParams.has("page"), false);
    });

    it("counts active filters with the price range once and fixed filters not at all", () => {
        assert.equal(activeFilterCount({ min: "1", max: "9", brand: "x", on_sale: "1" }, { on_sale: "1" }), 2);
        assert.equal(activeFilterCount({ max: "9" }), 1);
        assert.equal(activeFilterCount({ q: "x", sort: "newest" }), 0);
    });

    it("builds the client query with fixed params on top and without page or blanks", () => {
        assert.deepEqual(listingQuery({ q: "a", page: "2", brand: "" }, { category: "12" }), { q: "a", category: "12" });
        assert.deepEqual(listingQuery({ brand: "b" }, {}, { q: "x" }), { q: "x", brand: "b" });
    });

    it("reads only documented sorts", () => {
        assert.equal(currentSort({ sort: "popularity" }), "popularity");
        assert.equal(currentSort({ sort: "random" }), null);
        assert.equal(currentSort({}), null);
    });
});

describe("filter model: chips", () => {
    it("labels chips from the facets in a stable order", () => {
        const chips = activeFilterChips(
            { min: "۱۰۰۰", brand: "samsung", in_stock: "1", attr: "color:blue", on_sale: "1" },
            facets,
            { on_sale: "1" },
        );
        assert.deepEqual(
            chips.map((c) => c.key),
            ["in_stock", "brand", "attr", "price"],
        );
        const attr = chips.find((c) => c.key === "attr");
        assert.ok(attr && attr.key === "attr");
        assert.equal(attr.name, "Colour");
        assert.equal(attr.label, "Blue");
        const price = chips.find((c) => c.key === "price");
        assert.ok(price && price.key === "price");
        assert.equal(price.min, 1000);
        assert.equal(price.max, null);
        assert.deepEqual(price.remove, { min: null, max: null });
    });

    it("falls back to raw URL values for unknown brands and terms", () => {
        const chips = activeFilterChips({ brand: "ghost", attr: "fabric:silk" }, facets);
        assert.deepEqual(
            chips.map((c) => ("label" in c ? c.label : null)),
            ["ghost", "silk"],
        );
    });
});

describe("filter model: prices", () => {
    it("parses Persian, Arabic and Latin digits with separators, rejecting junk", () => {
        assert.equal(parsePrice("۱۲٬۵۰۰"), 12500);
        assert.equal(parsePrice("٣٤٥"), 345);
        assert.equal(parsePrice("1,000,000"), 1_000_000);
        assert.equal(parsePrice("12abc"), null);
        assert.equal(parsePrice(""), null);
        assert.equal(parsePrice(undefined), null);
    });

    it("steps a slider in 1/2/5 × 10ⁿ increments, about 100 stops", () => {
        assert.equal(priceStep(1000), 10);
        assert.equal(priceStep(35_000_000), 500_000);
        assert.equal(priceStep(150), 2);
        assert.equal(priceStep(0), 1);
    });

    it("rounds bucket edges to two significant digits", () => {
        assert.equal(niceRound(1_234_567), 1_200_000);
        assert.equal(niceRound(87), 87);
        assert.equal(niceRound(0), 0);
    });

    it("splits a span into three friendly buckets, or none when it is flat or unknown", () => {
        const buckets = priceBuckets({ min: 1_000_000, max: 90_000_000 });
        assert.deepEqual(buckets, [
            { min: null, max: 31_000_000 },
            { min: 31_000_000, max: 60_000_000 },
            { min: 60_000_000, max: null },
        ]);
        assert.deepEqual(priceBuckets({ min: 5, max: 5 }), []);
        assert.deepEqual(priceBuckets(null), []);
    });

    it("labels amounts in the locale's digits with the currency", () => {
        assert.equal(amountLabel(1250000.4, "en", "Toman"), "1,250,000 Toman");
        assert.equal(amountLabel(1250, "fa", "تومان"), "۱٬۲۵۰ تومان");
    });
});

describe("filter model: facets and search helpers", () => {
    it("detects colour facets only when every term has a colour", () => {
        assert.equal(isSwatchFacet(facets.attributes[0]!), true);
        assert.equal(isSwatchFacet(facets.attributes[1]!), false);
        assert.equal(isSwatchFacet({ terms: [] }), false);
    });

    it("matches brands by folded name, needing two characters", () => {
        assert.deepEqual(
            matchBrands(facets.brands, "sam").map((b) => b.value),
            ["samsung"],
        );
        assert.deepEqual(
            matchBrands(facets.brands, "شيائومي").map((b) => b.value),
            ["شیائومی"],
        );
        assert.deepEqual(matchBrands(facets.brands, "s"), []);
    });
});
