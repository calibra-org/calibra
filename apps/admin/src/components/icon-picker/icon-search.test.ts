import { foldSearchText } from "@raayti/links";
import { buildIconSearchIndex, foldIconQuery as foldWith, searchIcons, selectCategories } from "@raayti/shared/icon-catalogue";
import { lucideIconCatalogue } from "@raayti/shared/icon-catalogue/data";
import { describe, expect, it } from "vitest";

import { categoryIconSuggestions } from "#/views/products/categories/category-icon-field";

/** The admin's picker search: the shared rules with `foldSearchText`. */
const { search, categories } = lucideIconCatalogue(foldSearchText);
const foldIconQuery = (text: string) => foldWith(text, foldSearchText);

describe("foldIconQuery", () => {
    it("folds Arabic letters, ZWNJ, digits, case and hyphens", () => {
        expect(foldIconQuery("گوشي‌ موبايل")).toBe("گوشی موبایل");
        expect(foldIconQuery("Gamepad-۲")).toBe("gamepad 2");
        expect(foldIconQuery("  shopping_cart  ")).toBe("shopping cart");
    });
});

describe("searchIcons", () => {
    it("returns nothing for an empty query (the picker browses instead)", () => {
        expect(searchIcons(search, "  ")).toEqual([]);
    });

    it("ranks the exact name, then name prefixes", () => {
        expect(searchIcons(search, "laptop")[0]).toBe("laptop");
        expect(searchIcons(search, "Gamepad 2")[0]).toBe("gamepad-2");
        expect(searchIcons(search, "shopping-cart")[0]).toBe("shopping-cart");
    });

    it("puts the shared category vocabulary's icon first", () => {
        expect(searchIcons(search, "گوشی")[0]).toBe("smartphone");
        expect(searchIcons(search, "کنسول")[0]).toBe("gamepad-2");
        const phone = searchIcons(search, "phone");
        expect(phone.indexOf("smartphone")).toBeLessThan(phone.indexOf("phone-call"));
    });

    it("finds icons by curated Persian keywords, however they are spelled", () => {
        expect(searchIcons(search, "سبد خرید").slice(0, 3)).toContain("shopping-cart");
        expect(searchIcons(search, "ارسال")).toContain("truck");
        expect(searchIcons(search, "تخفيف")).toContain("badge-percent");
    });

    it("finds icons by lucide's tags and by a category's Persian title", () => {
        expect(searchIcons(search, "cellphone")).toContain("smartphone");
        const food = searchIcons(search, "خوراکی");
        expect(food).toContain("pizza");
        expect(food).toContain("coffee");
    });

    it("needs every word to hit", () => {
        const results = searchIcons(search, "cart plus");
        expect(results[0]).toBe("shopping-cart-plus");
        expect(results).not.toContain("plus");
    });

    it("returns nothing for gibberish", () => {
        expect(searchIcons(search, "zzqqxx")).toEqual([]);
    });

    it("breaks ties by the shorter name, then alphabetically", () => {
        const index = buildIconSearchIndex(
            ["box-b", "box-a", "box"].map((name) => ({ name, tags: [], keywords: [], categories: [] })),
            foldSearchText,
        );
        expect(searchIcons(index, "bo")).toEqual(["box", "box-a", "box-b"]);
    });
});

describe("selectCategories", () => {
    it("restricts and reorders the browse categories, ignoring unknown ids", () => {
        expect(selectCategories(categories, ["food-beverage", "nope", "shopping"]).map((c) => c.id)).toEqual([
            "food-beverage",
            "shopping",
        ]);
        expect(selectCategories(categories, undefined)).toHaveLength(categories.length);
    });
});

describe("categoryIconSuggestions", () => {
    it("derives suggestions from the category name and keeps the current pick", () => {
        expect(categoryIconSuggestions("کنسول بازی", "rocket")).toEqual(["gamepad-2", "rocket"]);
        expect(categoryIconSuggestions("", null)).toEqual([]);
    });
});
