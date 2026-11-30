import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { catalogHref } from "#/lib/catalog-query";
import {
    activeFilterChips,
    activeFilterCount,
    amountInputText,
    amountLabel,
    caretAfterDigits,
    collapsedOptions,
    countDigits,
    currentSort,
    draftChanges,
    draftFromParams,
    fitHeight,
    openWithNewlyActive,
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

describe("filter model: amount fields", () => {
    it("groups typed digits in the locale's script, whatever script was typed", () => {
        assert.equal(amountInputText("1250000", "fa"), "۱٬۲۵۰٬۰۰۰");
        assert.equal(amountInputText("۱۲۵۰۰۰۰", "en"), "1,250,000");
        assert.equal(amountInputText("٣٤٥", "fa"), "۳۴۵");
    });

    it("drops separators, stray characters and leading zeros", () => {
        assert.equal(amountInputText("۱٬۲۵۰,۰ab0", "en"), "125,000");
        assert.equal(amountInputText("000420", "en"), "420");
        assert.equal(amountInputText("0", "fa"), "۰");
        assert.equal(amountInputText("abc", "fa"), "");
        assert.equal(amountInputText("", "en"), "");
    });

    it("caps runaway input at the maximum digit count", () => {
        assert.equal(countDigits(amountInputText("9".repeat(30), "en")), 13);
    });

    it("counts digits in any script, ignoring separators", () => {
        assert.equal(countDigits("۱٬۲۵۰,000 x"), 7);
        assert.equal(countDigits(""), 0);
    });

    it("places the caret right after the n-th digit, skipping separators", () => {
        assert.equal(caretAfterDigits("1,250,000", 1), 1);
        assert.equal(caretAfterDigits("1,250,000", 2), 3);
        assert.equal(caretAfterDigits("۱٬۲۵۰٬۰۰۰", 4), 5);
        assert.equal(caretAfterDigits("1,250", 0), 0);
        assert.equal(caretAfterDigits("1,250", 9), 5);
    });
});

describe("filter model: collapsed facet lists", () => {
    const options = ["a", "b", "c", "d", "e", "f", "g", "h"];
    const none = () => false;

    it("shows the first `limit` options and counts the rest", () => {
        assert.deepEqual(collapsedOptions(options, 5, false, none), { shown: ["a", "b", "c", "d", "e"], hidden: 3 });
    });

    it("keeps a selected option past the cut visible", () => {
        assert.deepEqual(
            collapsedOptions(options, 5, false, (o) => o === "g"),
            {
                shown: ["a", "b", "c", "d", "e", "g"],
                hidden: 2,
            },
        );
        assert.deepEqual(collapsedOptions(options, 5, false, (o) => o === "b").hidden, 3);
    });

    it("shows everything when expanded or only one past the limit", () => {
        assert.deepEqual(collapsedOptions(options, 5, true, none), { shown: options, hidden: 0 });
        assert.deepEqual(collapsedOptions(options, 7, false, none), { shown: options, hidden: 0 });
        assert.deepEqual(collapsedOptions(options, 8, false, none).hidden, 0);
    });
});

describe("filter model: sidebar open sections", () => {
    it("opens a section whose filter just became active, keeping the shopper's choices", () => {
        assert.deepEqual(openWithNewlyActive(["price", "attr:color"], [], ["brand"]), ["price", "attr:color", "brand"]);
    });

    it("never reopens a section the shopper closed while its filter stayed active", () => {
        assert.deepEqual(openWithNewlyActive([], ["brand"], ["brand"]), []);
    });

    it("keeps sections open when their filter is removed, and does not duplicate open ones", () => {
        assert.deepEqual(openWithNewlyActive(["brand"], ["brand"], []), ["brand"]);
        assert.deepEqual(openWithNewlyActive(["brand"], [], ["brand"]), ["brand"]);
    });
});

describe("filter model: sticky panel height", () => {
    it("fills the viewport below the panel's top, less the gap", () => {
        assert.equal(fitHeight(900, 120, 16), 764);
        assert.equal(fitHeight(900, 120.6, 16), 763);
    });

    it("never counts space above the viewport and floors at the minimum", () => {
        assert.equal(fitHeight(900, -300, 16), 884);
        assert.equal(fitHeight(900, 800, 16), 240);
        assert.equal(fitHeight(900, 800, 16, 100), 100);
    });
});
