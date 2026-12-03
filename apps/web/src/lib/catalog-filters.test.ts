import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
    activeFilterCount,
    draftChanges,
    draftFromParams,
    formatPriceInput,
    parsePriceInput,
    priceDigits,
    priceStep,
    probeQuery,
    sameDraft,
    searchOptions,
    spanPercent,
    swatchInk,
} from "#/lib/catalog-filters";

describe("price input", () => {
    it("folds Persian and Arabic-Indic digits and drops separators", () => {
        assert.equal(priceDigits("۱۲۰٬۰۰۰"), "120000");
        assert.equal(priceDigits("١٥,٠٠٠ تومان"), "15000");
        assert.equal(priceDigits("007"), "7");
        assert.equal(priceDigits(""), "");
        assert.equal(priceDigits(undefined), "");
    });

    it("parses to a whole number or null", () => {
        assert.equal(parsePriceInput("۲۵۰٬۰۰۰"), 250000);
        assert.equal(parsePriceInput("  "), null);
        assert.equal(parsePriceInput("abc"), null);
        assert.equal(parsePriceInput("0"), 0);
    });

    it("formats grouped in the locale's digits", () => {
        assert.equal(formatPriceInput("1200000", "fa"), "۱٬۲۰۰٬۰۰۰");
        assert.equal(formatPriceInput("۱۲۰۰", "en"), "1,200");
        assert.equal(formatPriceInput("", "fa"), "");
    });
});

describe("price slider", () => {
    it("rounds the step to 1/2/5 × 10ⁿ for about a hundred stops", () => {
        assert.equal(priceStep(1_000_000), 10_000);
        assert.equal(priceStep(180_000), 2_000);
        assert.equal(priceStep(450), 5);
        assert.equal(priceStep(30), 1);
        assert.equal(priceStep(0), 1);
    });

    it("places values on the span as a clamped percentage", () => {
        assert.equal(spanPercent(50, 0, 200), 25);
        assert.equal(spanPercent(-10, 0, 200), 0);
        assert.equal(spanPercent(500, 0, 200), 100);
        assert.equal(spanPercent(5, 10, 10), 0);
    });
});

describe("drafts", () => {
    it("reads only the narrowing filters and maps back to a full change set", () => {
        const draft = draftFromParams({ q: "x", brand: "apple", in_stock: "1", sort: "newest", min: "" });
        assert.deepEqual(draft, { brand: "apple", in_stock: "1" });
        assert.deepEqual(draftChanges(draft), {
            in_stock: "1",
            on_sale: null,
            featured: null,
            brand: "apple",
            min: null,
            max: null,
            attr: null,
        });
    });

    it("compares drafts ignoring blanks", () => {
        assert.equal(sameDraft({ brand: "a", min: "" }, { brand: "a" }), true);
        assert.equal(sameDraft({ brand: "a" }, { brand: "b" }), false);
    });

    it("counts a price range once", () => {
        assert.equal(activeFilterCount({ min: "1", max: "9", brand: "a", on_sale: "1" }), 3);
        assert.equal(activeFilterCount({ q: "phone", sort: "newest" }), 0);
    });
});

describe("searchOptions", () => {
    const brands = [{ label: "سامسونگ" }, { label: "اپل" }, { label: "Xiaomi" }];

    it("matches folded labels, keeps all on a blank query", () => {
        assert.equal(searchOptions(brands, " ").length, 3);
        assert.deepEqual(searchOptions(brands, "xia"), [{ label: "Xiaomi" }]);
        assert.deepEqual(searchOptions(brands, "سام"), [{ label: "سامسونگ" }]);
        assert.deepEqual(searchOptions([{ label: "کتاب" }], "كتا"), [{ label: "کتاب" }]);
    });
});

describe("probeQuery", () => {
    it("keeps the listing's query, applies the draft and the fixed scope, drops page and sort", () => {
        const qs = new URLSearchParams(
            probeQuery(
                { q: "phone", brand: "old", page: "3", sort: "newest" },
                { brand: "apple", min: "۱۰٬۰۰۰" },
                { category: "12" },
                "fa",
            ),
        );
        assert.equal(qs.get("q"), "phone");
        assert.equal(qs.get("brand"), "apple");
        assert.equal(qs.get("min"), "10000");
        assert.equal(qs.get("category"), "12");
        assert.equal(qs.get("limit"), "1");
        assert.equal(qs.get("locale"), "fa");
        assert.equal(qs.has("page"), false);
        assert.equal(qs.has("sort"), false);
    });
});

describe("swatchInk", () => {
    it("picks the more legible checkmark ink and flags pale swatches", () => {
        assert.deepEqual(swatchInk("#000000"), { ink: "light", light: false });
        assert.deepEqual(swatchInk("#ffffff"), { ink: "dark", light: true });
        assert.equal(swatchInk("#fde047").ink, "dark");
        assert.equal(swatchInk("rgb(30, 64, 175)").ink, "light");
        assert.deepEqual(swatchInk("not-a-colour"), { ink: "dark", light: true });
    });
});
