import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { buildCategoryTree, categoryIcon, categoryPath, foldText, matchCategories } from "#/templates/bazaar/lib/category-tree";
import { canQuickAdd, hasLiveDeal, isSoldOut, onlyLiveDeals, productHref, saleDiscount } from "#/templates/bazaar/lib/product";
import { chunk, dragFlingTarget, railEdges, railScrollDelta, railStep } from "#/templates/bazaar/lib/rail";
import { badgeClasses, buttonClasses, chipClasses, countLabel, iconButtonClasses } from "#/templates/bazaar/ui/styles";

const NOW = Date.parse("2026-11-30T12:00:00Z");

describe("category tree", () => {
    const flat = [
        { id: 1, parent_id: null, name: "Phones", slug: "phones", menu_order: 2 },
        { id: 2, parent_id: null, name: "Laptops", slug: "laptops", menu_order: 1, image_url: "https://cdn/l.png" },
        { id: 3, parent_id: 1, name: "Android", slug: "android", menu_order: 0 },
        { id: 4, parent_id: 3, name: "Samsung", slug: null, menu_order: 0 },
        { id: 5, parent_id: 4, name: "Too deep", slug: "deep", menu_order: 0 },
        { id: 6, parent_id: 99, name: "Orphan", slug: "orphan", menu_order: 9 },
        { id: 7, parent_id: null, name: "  ", slug: "blank", menu_order: 0 },
        { id: 8, parent_id: 8, name: "Self", slug: "self", menu_order: 10 },
    ];
    const tree = buildCategoryTree(flat);

    it("orders roots by menu order, keeps orphans and self-parents as roots, drops nameless", () => {
        assert.deepEqual(
            tree.map((n) => n.name),
            ["Laptops", "Phones", "Orphan", "Self"],
        );
    });

    it("nests to three levels with slug or id links and images", () => {
        const phones = tree[1]!;
        assert.equal(phones.children[0]!.name, "Android");
        assert.equal(phones.children[0]!.children[0]!.href, "/category/4");
        assert.deepEqual(phones.children[0]!.children[0]!.children, []);
        assert.equal(tree[0]!.image, "https://cdn/l.png");
        assert.equal(phones.image, null);
    });

    it("gives each node the merchant's icon, else a name-based default, else none", () => {
        const icons = buildCategoryTree([
            { id: 1, parent_id: null, name: "گوشی موبایل", menu_order: 0, icon: "rocket" },
            { id: 2, parent_id: null, name: "کنسول بازی", menu_order: 1, icon: null },
            { id: 3, parent_id: null, name: "ناشناخته", menu_order: 2 },
            { id: 4, parent_id: null, name: "لپ تاپ", menu_order: 3, icon: "  " },
        ]);
        assert.deepEqual(
            icons.map((n) => n.icon),
            ["rocket", "gamepad-2", null, "laptop"],
        );
        assert.equal(categoryIcon({ name: "Headphones", icon: undefined }), "headphones");
    });

    it("finds a category's path and matches names", () => {
        assert.deepEqual(
            categoryPath(tree, 4).map((n) => n.id),
            [1, 3, 4],
        );
        assert.deepEqual(categoryPath(tree, 404), []);
        assert.deepEqual(
            matchCategories(tree, "an").map((n) => n.name),
            ["Orphan", "Android"],
        );
        assert.deepEqual(matchCategories(tree, "a"), []);
    });

    it("folds Arabic letter variants", () => {
        assert.equal(foldText(" كتاب علمي "), "کتاب علمی");
    });
});

describe("product helpers", () => {
    const base = {
        id: 3,
        slug: "phone x",
        on_sale: true,
        regular_price: 1000,
        effective_price: 750,
        type: "simple" as const,
        stock_status: "in_stock" as const,
    };

    it("links by slug, else id", () => {
        assert.equal(productHref(base), "/product/phone%20x");
        assert.equal(productHref({ id: 3, slug: null }), "/product/3");
    });

    it("badges a discount only while the API says on sale", () => {
        assert.equal(saleDiscount(base), 25);
        assert.equal(saleDiscount({ ...base, on_sale: false }), null);
    });

    it("knows live deals, sold out, quick add", () => {
        assert.equal(hasLiveDeal({ on_sale: true, sale_ends_at: new Date(NOW + 1000).toISOString() }, NOW), true);
        assert.equal(hasLiveDeal({ on_sale: true, sale_ends_at: new Date(NOW - 1000).toISOString() }, NOW), false);
        assert.equal(hasLiveDeal({ on_sale: false, sale_ends_at: new Date(NOW + 1000).toISOString() }, NOW), false);
        assert.equal(isSoldOut({ stock_status: "out_of_stock" }), true);
        assert.equal(canQuickAdd(base), true);
        assert.equal(canQuickAdd({ ...base, type: "variable" as never }), false);
        assert.equal(canQuickAdd({ ...base, stock_status: "out_of_stock" }), false);
        assert.equal(canQuickAdd({ ...base, effective_price: null }), false);
        assert.deepEqual(onlyLiveDeals([base, { ...base, on_sale: false }]), [base]);
    });
});

describe("rail math", () => {
    it("projects a drag fling along its velocity, capped, and ignores bad input", () => {
        assert.equal(dragFlingTarget(100, 0), 100);
        assert.equal(dragFlingTarget(100, 1), 360);
        assert.equal(dragFlingTarget(-500, -1), -760);
        assert.equal(dragFlingTarget(0, 50), 4 * 260);
        assert.equal(dragFlingTarget(0, -50), -4 * 260);
        assert.equal(dragFlingTarget(10, Number.NaN), 10);
    });

    it("pages most of a viewport, with a floor", () => {
        assert.equal(railStep(1000), 850);
        assert.equal(railStep(50), 120);
    });

    it("scrolls forward leftward in RTL", () => {
        assert.equal(railScrollDelta("forward", 1000, false), 850);
        assert.equal(railScrollDelta("back", 1000, false), -850);
        assert.equal(railScrollDelta("forward", 1000, true), -850);
        assert.equal(railScrollDelta("back", 1000, true), 850);
    });

    it("detects the edges in both directions", () => {
        assert.deepEqual(railEdges({ scrollLeft: 0, scrollWidth: 1000, clientWidth: 400 }), { atStart: true, atEnd: false });
        assert.deepEqual(railEdges({ scrollLeft: -600, scrollWidth: 1000, clientWidth: 400 }), { atStart: false, atEnd: true });
        assert.deepEqual(railEdges({ scrollLeft: 0, scrollWidth: 400, clientWidth: 400 }), { atStart: true, atEnd: true });
    });

    it("chunks lists into columns", () => {
        assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
        assert.deepEqual(chunk([], 3), []);
    });
});

describe("primitive recipes", () => {
    it("caps count badges and hides zero", () => {
        assert.equal(countLabel(0), null);
        assert.equal(countLabel(null), null);
        assert.equal(countLabel(5), "5");
        assert.equal(countLabel(120), "99+");
        assert.equal(countLabel(12, 9), "9+");
    });

    it("maps variants to semantic tokens only, with a focus ring", () => {
        const all = [
            buttonClasses({ variant: "primary" }),
            buttonClasses({ variant: "outline", size: "lg", block: true }),
            iconButtonClasses({ variant: "surface" }),
            badgeClasses({ tone: "sale" }),
            chipClasses({ active: true }),
        ].join(" ");
        assert.match(buttonClasses(), /bg-accent text-accent-foreground/);
        assert.match(buttonClasses({ size: "lg" }), /h-12/);
        assert.match(buttonClasses({ block: true }), /w-full/);
        assert.match(all, /focus-visible:ring-ring/);
        assert.doesNotMatch(all, /(bg|text|border)-(red|blue|green|gray|slate|zinc|neutral|black|white)\b/);
    });

    it("lets callers append classes", () => {
        assert.match(buttonClasses({ className: "mt-2" }), /mt-2$/);
    });
});
