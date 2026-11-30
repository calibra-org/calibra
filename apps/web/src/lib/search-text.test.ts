import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { foldText, matchBrands } from "#/lib/search-text";

describe("foldText", () => {
    it("folds Arabic yeh/kaf, case and spacing", () => {
        assert.equal(foldText("  كتاب  ALI  "), "کتاب ali");
        assert.equal(foldText("علي"), "علی");
    });
});

describe("matchBrands", () => {
    const brands = [
        { id: 1, slug: "samsung", name: "سامسونگ" },
        { id: 2, slug: null, name: "Samsonite" },
        { id: 3, slug: "xiaomi", name: "شیائومی" },
        { id: 4, slug: "blank", name: "   " },
    ];

    it("matches by folded name in the shop's order, slug else id as the URL value", () => {
        assert.deepEqual(matchBrands(brands, "sams"), [{ value: "2", label: "Samsonite" }]);
        assert.deepEqual(matchBrands(brands, "سام"), [{ value: "samsung", label: "سامسونگ" }]);
        assert.deepEqual(matchBrands(brands, "شيائومي"), [{ value: "xiaomi", label: "شیائومی" }]);
    });

    it("needs two characters and stops at the limit", () => {
        assert.deepEqual(matchBrands(brands, "s"), []);
        assert.equal(matchBrands([...brands, { id: 5, slug: "sam2", name: "Samsung 2" }], "sa", 1).length, 1);
    });

    it("never suggests a nameless brand", () => {
        assert.deepEqual(matchBrands(brands, "  "), []);
    });
});
