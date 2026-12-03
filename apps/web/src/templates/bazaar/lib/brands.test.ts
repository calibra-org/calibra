import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Brand } from "#/lib/data";
import { brandLetter, brandListingHref, groupBrandsByLetter, toBrandTiles } from "#/templates/bazaar/lib/brands";

const tile = (id: number, name: string) => ({ id, name, slug: null, image: null });

describe("toBrandTiles", () => {
    it("drops nameless brands, trims names and reads the served image_url", () => {
        const brands = [
            { id: 1, name: "  سامسونگ ", slug: "samsung", menu_order: 0, locale: "fa", image_url: "https://cdn/x.png" },
            { id: 2, name: "  ", slug: "blank", menu_order: 1, locale: "fa" },
            { id: 3, name: null, slug: null, menu_order: 2, locale: "fa" },
        ] as unknown as Brand[];
        assert.deepEqual(toBrandTiles(brands), [{ id: 1, name: "سامسونگ", slug: "samsung", image: "https://cdn/x.png" }]);
    });
});

describe("brandListingHref", () => {
    it("prefers the slug and falls back to the id", () => {
        assert.equal(brandListingHref({ id: 7, slug: "ال جی" }), "/products?brand=%D8%A7%D9%84+%D8%AC%DB%8C");
        assert.equal(new URL(brandListingHref({ id: 7, slug: "ال جی" }), "http://x.test").searchParams.get("brand"), "ال جی");
        assert.equal(brandListingHref({ id: 7, slug: null }), "/products?brand=7");
    });
});

describe("brandLetter", () => {
    it("folds Arabic variants and alef-madda onto the Persian letter", () => {
        assert.equal(brandLetter("آسوس"), "ا");
        assert.equal(brandLetter("كنون"), "ک");
        assert.equal(brandLetter("يونيک"), "ی");
    });
    it("upper-cases Latin and buckets digits and symbols under #", () => {
        assert.equal(brandLetter("apple"), "A");
        assert.equal(brandLetter("3M"), "#");
        assert.equal(brandLetter(""), "#");
    });
});

describe("groupBrandsByLetter", () => {
    const brands = [tile(1, "Xiaomi"), tile(2, "سامسونگ"), tile(3, "اپل"), tile(4, "آسوس"), tile(5, "3M"), tile(6, "Anker")];

    it("puts Persian letters first in fa, then Latin, then #", () => {
        const groups = groupBrandsByLetter(brands, "fa");
        assert.deepEqual(
            groups.map((g) => g.letter),
            ["ا", "س", "A", "X", "#"],
        );
        assert.deepEqual(groups[0]!.brands.map((b) => b.id).toSorted(), [3, 4]);
    });

    it("puts Latin first in en", () => {
        assert.deepEqual(
            groupBrandsByLetter(brands, "en").map((g) => g.letter),
            ["A", "X", "ا", "س", "#"],
        );
    });
});
