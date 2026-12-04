import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { CardProduct } from "#/lib/client/card-product";
import type { PersonalCard } from "#/lib/client/use-personal-recs";
import { shortcutHref } from "#/templates/bazaar/catalog/shortcut-href";
import { categoryRailHref, rankSetting, trendingOrBest } from "#/templates/bazaar/lib/home";
import { forYouWidget, pageRecsWidgets, personalOfferCards } from "#/templates/bazaar/lib/personal";
import { bestSellersInKey } from "#/templates/bazaar/lib/rank-title";

import { latestPurchaseIds } from "./device";
import { cleanWidget, hasSeeds, sanitizeRecsBody } from "./request";

/** Recommendations, Phase 2 in the storefront (`docs/recommendations-reference.md`, W7, W10, W11, W13, W14, W16, W19). */

const section = (type: string, settings: Record<string, unknown> = {}) => ({ type: `bazaar.${type}`, settings });

describe("Phase 2 widgets in the one request per page", () => {
    it("the for-you rail's source picks its widget; the offer cards carry the price-band switch", () => {
        assert.equal(forYouWidget("browsing"), "related_viewed");
        assert.equal(forYouWidget("trending_categories"), "popular_in_categories");
        assert.equal(forYouWidget("picked"), "picked_for_you");
        assert.equal(forYouWidget(undefined), "related_viewed");
        assert.deepEqual(
            pageRecsWidgets([
                section("offer_grids", { max_grids: 2, price_band: false }),
                section("for_you_rail", { source: "picked", count: 6 }),
            ]),
            [
                { key: "offer_cards", count: 2, price_band: false },
                { key: "picked_for_you", count: 8 },
            ],
        );
    });

    it("a category page and the order confirmation send their own widgets; malformed ones are dropped", () => {
        assert.deepEqual(cleanWidget({ key: "category_shortcuts", count: 9, category_id: 12 }), {
            key: "category_shortcuts",
            count: 4,
            category_id: 12,
        });
        assert.equal(cleanWidget({ key: "category_shortcuts", count: 4 }), null, "a category page without its category");
        assert.deepEqual(cleanWidget({ key: "next_order", count: 2, anchor_ids: [3, 3, -1, 4] }), {
            key: "next_order",
            count: 4,
            anchor_ids: [3, 4],
        });
        const body = sanitizeRecsBody({ page: "checkout_success", widgets: [{ key: "next_order", count: 8, anchor_ids: [5] }] });
        assert.equal(body?.page, "checkout_success");
        assert.equal(sanitizeRecsBody({ page: "account", widgets: [{ key: "next_order", count: 8 }] }), null);
        assert.ok(hasSeeds({ viewed: [], cart: [], anchors: 1 }), "a purchase alone is enough to ask");
        assert.ok(!hasSeeds({ viewed: [], cart: [] }));
    });

    it("the device's newest purchase: the products that share the latest timestamp", () => {
        const raw = JSON.stringify([
            { id: 7, at: "2026-12-04T10:00:00.000Z" },
            { id: 8, at: "2026-12-04T10:00:00.000Z" },
            { id: 2, at: "2026-11-01T10:00:00.000Z" },
            { id: "x", at: "nope" },
        ]);
        assert.deepEqual(latestPurchaseIds(raw), [7, 8]);
        assert.deepEqual(latestPurchaseIds(null), []);
        assert.deepEqual(latestPurchaseIds("{"), []);
    });
});

describe("the price-band card (W7)", () => {
    it("titled with the category and the formatted threshold, linked to the listing capped at it", () => {
        const product = (id: number) => ({ id, name: `p${id}`, slug: `p${id}` }) as unknown as CardProduct;
        const cards: PersonalCard[] = [
            {
                kind: "price_band",
                price_max: 6_400_000,
                category: { id: 5, name: "کفش", slug: "shoes" },
                items: [1, 2, 3, 4].map((id) => ({ product: product(id), reasons: ["in_category" as const], category_id: 5 })),
                categories: [],
            },
            { kind: "price_band", price_max: null, category: { id: 6, name: "کیف", slug: null }, items: [], categories: [] },
        ];
        const out = personalOfferCards(
            cards,
            {
                keepShopping: "k {category}",
                picks: "p {category}",
                subtitle: "بر اساس بازدیدهای شما",
                deals: "d",
                dealsHref: "/deals",
                priceBand: "{category} زیر {price}",
            },
            {
                category: (c) => `/category/${c.slug ?? c.id}`,
                product: (p) => `/product/${p.slug}`,
                image: () => null,
                percent: () => null,
                priceBand: (c, max) => `/category/${c.slug ?? c.id}?max=${max / 10}`,
                price: (minor) => `${minor / 10} تومان`,
            },
        );
        assert.equal(out.length, 1, "a band without a threshold is dropped");
        assert.deepEqual(
            { title: out[0]!.title, href: out[0]!.href, widget: out[0]!.widget },
            { title: "کفش زیر 640000 تومان", href: "/category/shoes?max=640000", widget: "price_band" },
        );
    });
});

describe("trending rails and shortcuts (W16, W19)", () => {
    it("trending shows only with enough trending items, else the best sellers", () => {
        assert.deepEqual(trendingOrBest([1, 2, 3, 4], [9]), { products: [1, 2, 3, 4], trending: true });
        assert.deepEqual(trendingOrBest([1, 2], [9, 8]), { products: [9, 8], trending: false });
        assert.equal(rankSetting("trending"), "trending");
        assert.equal(rankSetting("nonsense"), "best_selling");
        assert.ok(!categoryRailHref(3, "trending").includes("trending"), "trending never paginates a listing");
    });

    it("a category's ranked rail says 'best sellers' only when the rank rests on sales (W15)", () => {
        assert.equal(bestSellersInKey("sales"), "bestSellersIn");
        assert.equal(bestSellersInKey("engagement"), "mostViewedIn");
        assert.equal(bestSellersInKey(undefined), "mostViewedIn", "no answer is never a best-seller claim");
    });

    it("a brand chip is this listing with the brand filter, page reset", () => {
        assert.equal(
            shortcutHref("/category/phones", { sort: "newest", page: "3" }, "samsung"),
            "/category/phones?sort=newest&brand=samsung",
        );
    });
});
