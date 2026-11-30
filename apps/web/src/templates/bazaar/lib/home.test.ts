import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { CardProduct } from "#/lib/client/card-product";
import { orderByIds } from "#/lib/recently-viewed";
import type { CategoryNode } from "#/templates/bazaar/lib/category-tree";
import {
    bestDiscount,
    buildPromoBanners,
    categoryTileImage,
    heroTagline,
    onSaleFirst,
    orderDeals,
    pickHeroProducts,
    planCategorySections,
    topRated,
} from "#/templates/bazaar/lib/home";

const NOW = Date.parse("2026-11-30T12:00:00Z");

function product(id: number, over: Partial<CardProduct> = {}): CardProduct {
    return {
        id,
        type: "simple",
        name: `P${id}`,
        slug: `p${id}`,
        featured: false,
        featured_image_url: `https://cdn/p${id}.png`,
        regular_price: 1000,
        effective_price: 1000,
        on_sale: false,
        sale_ends_at: null,
        stock_status: "in_stock",
        ...over,
    };
}

function node(id: number, image: string | null = null): CategoryNode {
    return { id, name: `C${id}`, href: `/category/c${id}`, image, icon: null, children: [] };
}

const sale = (id: number, effective: number, over: Partial<CardProduct> = {}) =>
    product(id, { on_sale: true, effective_price: effective, ...over });

describe("pickHeroProducts", () => {
    it("takes featured first, tops up from the fallback, de-duplicates and caps", () => {
        const picked = pickHeroProducts([product(1), product(2)], [product(2), product(3), product(4)], 3);
        assert.deepEqual(
            picked.map((p) => p.id),
            [1, 2, 3],
        );
    });

    it("skips products without an image, without a price, or sold out", () => {
        const picked = pickHeroProducts(
            [
                product(1, { featured_image_url: null }),
                product(2, { effective_price: null }),
                product(3, { stock_status: "out_of_stock" }),
                product(4),
            ],
            [],
        );
        assert.deepEqual(
            picked.map((p) => p.id),
            [4],
        );
    });
});

describe("orderDeals", () => {
    it("keeps only live sales, soonest timed deal first, then open-ended ones in order", () => {
        const ordered = orderDeals(
            [
                sale(1, 900),
                sale(2, 900, { sale_ends_at: "2026-12-02T00:00:00Z" }),
                product(3),
                sale(4, 900, { sale_ends_at: "2026-12-01T00:00:00Z" }),
                sale(5, 900, { sale_ends_at: "2026-11-29T00:00:00Z" }),
            ],
            NOW,
        );
        assert.deepEqual(
            ordered.map((p) => p.id),
            [4, 2, 1, 5],
        );
    });
});

describe("onSaleFirst / bestDiscount", () => {
    it("moves on-sale products ahead without reordering within groups", () => {
        assert.deepEqual(
            onSaleFirst([product(1), sale(2, 900), product(3), sale(4, 800)]).map((p) => p.id),
            [2, 4, 1, 3],
        );
    });

    it("finds the biggest real discount and ignores sale prices outside the window", () => {
        assert.equal(bestDiscount([sale(1, 900), sale(2, 600), product(3, { effective_price: 100 })]), 40);
        assert.equal(bestDiscount([product(1)]), null);
    });
});

describe("heroTagline", () => {
    it("keeps a tagline in the page language and drops a Persian one on the English page", () => {
        assert.equal(heroTagline("تکنولوژی که هر روز همراه توست", "fa"), "تکنولوژی که هر روز همراه توست");
        assert.equal(heroTagline("تکنولوژی که هر روز همراه توست", "en"), null);
        assert.equal(heroTagline("Tech for every day", "en"), "Tech for every day");
        assert.equal(heroTagline("  ", "fa"), null);
    });
});

describe("categoryTileImage", () => {
    it("prefers the category image, then the first product image, then null", () => {
        assert.equal(categoryTileImage(node(1, "https://cdn/c.png"), [product(1)]), "https://cdn/c.png");
        assert.equal(categoryTileImage(node(1), [product(1, { featured_image_url: null }), product(2)]), "https://cdn/p2.png");
        assert.equal(categoryTileImage(node(1), []), null);
    });
});

describe("planCategorySections", () => {
    const many = (start: number, count: number, onSaleIds: number[] = []) =>
        Array.from({ length: count }, (_, i) => (onSaleIds.includes(start + i) ? sale(start + i, 900) : product(start + i)));

    it("fills grids from categories with enough products (on sale first), rails from the rest, then from grid leftovers", () => {
        const lists = [
            { node: node(1), products: many(100, 6, [104]) },
            { node: node(2), products: many(200, 2) },
            { node: node(3), products: many(300, 8) },
            { node: node(4), products: many(400, 5) },
        ];
        const { grids, rails } = planCategorySections(lists, { grids: 2, rails: 2 });
        assert.deepEqual(
            grids.map((g) => g.node.id),
            [1, 3],
        );
        assert.equal(grids[0]!.products[0]!.id, 104);
        assert.equal(grids[0]!.products.length, 4);
        assert.deepEqual(
            rails.map((r) => r.node.id),
            [4, 3],
        );
    });

    it("never repeats a grid product in its category's rail", () => {
        const lists = [{ node: node(1), products: many(100, 12) }];
        const { grids, rails } = planCategorySections(lists, { grids: 1, rails: 1 });
        const shown = new Set(grids[0]!.products.map((p) => p.id));
        assert.equal(rails.length, 1);
        assert.ok(rails[0]!.products.every((p) => !shown.has(p.id)));
        assert.equal(rails[0]!.products.length, 8);
    });

    it("returns nothing for an empty shop", () => {
        assert.deepEqual(planCategorySections([]), { grids: [], rails: [] });
    });
});

describe("topRated", () => {
    it("sorts rated products by average then count, and hides below the minimum", () => {
        const rated = [
            product(1, { rating_average: 4.2, review_count: 3 }),
            product(2, { rating_average: 4.8, review_count: 1 }),
            product(3, { rating_average: null, review_count: 0 }),
            product(4, { rating_average: 4.2, review_count: 9 }),
        ];
        assert.deepEqual(
            topRated(rated, 2).map((p) => p.id),
            [2, 4, 1],
        );
        assert.deepEqual(topRated(rated, 4), []);
        assert.deepEqual(topRated([product(1)], 1), []);
    });
});

describe("buildPromoBanners", () => {
    it("puts discount banners first (biggest first), then explore banners, skipping imageless categories", () => {
        const banners = buildPromoBanners([
            { node: node(1), products: [product(10)] },
            { node: node(2), products: [sale(20, 800), product(21)] },
            { node: node(3), products: [product(30, { featured_image_url: null })] },
            { node: node(4), products: [product(40), sale(41, 500)] },
        ]);
        assert.deepEqual(
            banners.map((b) => [b.category.id, b.kind, b.percent]),
            [
                [4, "discount", 50],
                [2, "discount", 20],
                [1, "explore", null],
            ],
        );
        assert.equal(banners[0]!.images[0], "https://cdn/p41.png");
        assert.equal(banners[0]!.href, "/products?category=4&on_sale=1");
        assert.equal(banners[2]!.href, "/category/c1");
    });

    it("caps the number of banners", () => {
        const lists = Array.from({ length: 6 }, (_, i) => ({ node: node(i + 1), products: [product(i + 1)] }));
        assert.equal(buildPromoBanners(lists, 4).length, 4);
    });
});

describe("orderByIds", () => {
    it("follows the id order and drops unknown ids", () => {
        assert.deepEqual(
            orderByIds([{ id: 1 }, { id: 2 }, { id: 3 }], [3, 9, 1]).map((p) => p.id),
            [3, 1],
        );
    });
});
