import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { CardProduct } from "#/lib/client/card-product";
import { orderByIds } from "#/lib/recently-viewed";
import type { CategoryNode } from "#/templates/bazaar/lib/category-tree";
import {
    STRIP_STYLES,
    TONE_CLASSES,
    badgeItems,
    bestDiscount,
    brandRow,
    buildPromoBanners,
    categoryRailHref,
    categoryRailSort,
    categoryTileImage,
    findCategoryNode,
    heroTagline,
    offerGridCount,
    onSaleFirst,
    orderDeals,
    pickHeroProducts,
    planCategorySections,
    ratingFloor,
    roundRobin,
    settingCount,
    settingRef,
    settingText,
    stripStyle,
    toneClasses,
    topRated,
    visibleShortcuts,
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

    it("applies the rating floor before the minimum count", () => {
        const rated = [
            product(1, { rating_average: 4.2, review_count: 3 }),
            product(2, { rating_average: 4.8, review_count: 1 }),
            product(3, { rating_average: 4.5, review_count: 2 }),
            product(4, { rating_average: 3.9, review_count: 9 }),
        ];
        assert.deepEqual(
            topRated(rated, 1, 4.5).map((p) => p.id),
            [2, 3],
        );
        assert.deepEqual(topRated(rated, 3, 4.5), []);
        assert.equal(topRated(rated, 1, 0).length, 4);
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

describe("Composer settings readers", () => {
    it("settingText picks the locale, falls back to Persian, trims and treats blanks as empty", () => {
        assert.equal(settingText({ fa: " سلام ", en: "Hello" }, "fa"), "سلام");
        assert.equal(settingText({ fa: "سلام", en: "Hello" }, "en"), "Hello");
        assert.equal(settingText({ fa: "سلام", en: "  " }, "en"), "سلام");
        assert.equal(settingText({ fa: "" }, "fa"), null);
        for (const raw of [null, undefined, "text", 3, { fa: 1 }]) assert.equal(settingText(raw, "fa"), null);
    });

    it("settingCount clamps whole numbers and falls back for anything else", () => {
        assert.equal(settingCount(8, 12, 4, 16), 8);
        assert.equal(settingCount(40, 12, 4, 16), 16);
        assert.equal(settingCount(1, 12, 4, 16), 4);
        assert.equal(settingCount(7.9, 12, 4, 16), 7);
        for (const raw of ["8", null, Number.NaN, Number.POSITIVE_INFINITY]) assert.equal(settingCount(raw, 12, 4, 16), 12);
    });

    it("settingRef accepts positive integer ids only", () => {
        assert.equal(settingRef({ id: 7 }), 7);
        for (const raw of [null, {}, { id: "7" }, { id: 0 }, { id: -2 }, { id: 1.5 }]) assert.equal(settingRef(raw), null);
    });

    it("ratingFloor reads the select values, anything else is no floor", () => {
        assert.equal(ratingFloor("4"), 4);
        assert.equal(ratingFloor("4.5"), 4.5);
        for (const raw of ["any", "6", "-1", 4, null]) assert.equal(ratingFloor(raw), 0);
    });

    it("tones map to theme surfaces only, unknown falls back", () => {
        assert.equal(toneClasses("accent_soft"), TONE_CLASSES.accent_soft);
        assert.equal(toneClasses("neon"), TONE_CLASSES.muted);
        assert.equal(toneClasses(undefined, "default"), TONE_CLASSES.default);
        assert.equal(toneClasses("constructor"), TONE_CLASSES.muted);
        for (const classes of Object.values(TONE_CLASSES)) assert.doesNotMatch(classes, /#|rgb|\[/);
    });

    it("the promo strip keeps today's deal gradient by default", () => {
        assert.equal(stripStyle(undefined), STRIP_STYLES.deal);
        assert.equal(stripStyle("muted"), STRIP_STYLES.muted);
        assert.equal(stripStyle("toString"), STRIP_STYLES.deal);
    });

    it("visibleShortcuts drops only the account shortcuts", () => {
        const all = ["deals", "orders", "brands", "lists"].map((key) => ({ key }));
        assert.equal(visibleShortcuts(all, true).length, 4);
        assert.deepEqual(
            visibleShortcuts(all, false).map((item) => item.key),
            ["deals", "brands"],
        );
    });

    it("findCategoryNode searches the whole tree", () => {
        const child = node(21);
        const tree = [node(1), { ...node(2), children: [{ ...node(20), children: [child] }] }];
        assert.equal(findCategoryNode(tree, 21), child);
        assert.equal(findCategoryNode(tree, 99), null);
    });

    it("brandRow keeps only logo brands when asked", () => {
        const brands = [
            { id: 1, image: "a.png" },
            { id: 2, image: null },
        ];
        assert.equal(brandRow(brands, false).length, 2);
        assert.deepEqual(
            brandRow(brands, true).map((b) => b.id),
            [1],
        );
    });

    it("badgeItems keeps drawable icons with a title in the locale, at most four", () => {
        const known = new Set(["Truck", "Gift"]);
        const item = (icon: string, fa: string, en?: string) => ({ icon, title: { fa, en }, body: { fa: "متن" } });
        const items = [item("Truck", "ارسال", "Delivery"), item("Skull", "بد"), item("Gift", ""), item("Gift", "هدیه")];
        assert.deepEqual(badgeItems(items, "en", known), [
            { icon: "Truck", title: "Delivery", body: "متن" },
            { icon: "Gift", title: "هدیه", body: "متن" },
        ]);
        assert.equal(
            badgeItems(
                Array.from({ length: 6 }, () => item("Truck", "x")),
                "fa",
                known,
            ).length,
            4,
        );
        assert.deepEqual(badgeItems("nope", "fa", known), []);
    });

    it("roundRobin takes items in turns, skips repeats and stops at max", () => {
        const ids = (...list: number[]) => list.map((id) => ({ id }));
        assert.deepEqual(
            roundRobin([ids(1), ids(10, 11, 12), ids(20, 1, 21)], 5).map((item) => item.id),
            [1, 10, 20, 11, 12],
        );
        assert.deepEqual(roundRobin([], 4), []);
        assert.equal(roundRobin([ids(1, 2, 3, 4, 5)], 4).length, 4);
    });

    it("category rails sort and link by the picked order", () => {
        assert.equal(categoryRailSort("newest"), "newest");
        assert.equal(categoryRailSort("price_desc"), "popularity");
        assert.equal(categoryRailHref(5, "discount"), "/products?category=5&sort=discount");
    });

    it("offerGridCount follows the offer-grids section wherever it is", () => {
        const grids = (max: unknown, hidden?: { mobile?: boolean; desktop?: boolean }) => ({
            type: "bazaar.offer_grids",
            settings: { max_grids: max },
            hidden,
        });
        assert.equal(offerGridCount([{ type: "bazaar.brands", settings: {} }]), 0);
        assert.equal(offerGridCount([grids(2)]), 2);
        assert.equal(offerGridCount([grids(undefined)]), 4);
        assert.equal(offerGridCount([grids(3, { mobile: true, desktop: true })]), 0);
    });

    it("the default settings keep the category split of the hand-written home", () => {
        const lists = Array.from({ length: 8 }, (_, i) => ({
            node: node(i + 1),
            products: Array.from({ length: 6 }, (_, p) => product((i + 1) * 100 + p)),
        }));
        const before = planCategorySections(lists);
        const after = planCategorySections(lists, {
            grids: offerGridCount([{ type: "bazaar.offer_grids", settings: { max_grids: 4 } }]),
            rails: 3,
        });
        assert.deepEqual(after, before);
    });
});
