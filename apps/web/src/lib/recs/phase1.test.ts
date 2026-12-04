import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { buildRecEvents } from "#/lib/audience/recs-beacon";
import type { CardProduct } from "#/lib/client/card-product";
import type { PersonalCard, PersonalRecs } from "#/lib/client/use-personal-recs";
import {
    liveWidget,
    mergeOfferCards,
    type OfferCardData,
    pageRecsWidgets,
    personalIsland,
    personalOfferCards,
} from "#/templates/bazaar/lib/personal";

import { addHidden, HIDDEN_LIMIT, noFlashScript, parseHidden, personalOn, wantsNoFlash } from "./device";
import { isBoughtTogether, orderByIds, rankCartComplements } from "./lists";
import { cleanWidget, sanitizeRecsBody } from "./request";

const section = (type: string, settings: Record<string, unknown> = {}, hidden?: { mobile?: boolean; desktop?: boolean }) => ({
    type: `bazaar.${type}`,
    settings,
    hidden,
});

describe("personal islands only where personalization is live (D9, recs_active)", () => {
    it("a section is an island only with its switch on AND the shop live", () => {
        assert.equal(personalIsland({}, true), true);
        assert.equal(personalIsland({ personalize: false }, true), false, "the merchant's section switch");
        assert.equal(personalIsland({}, false), false, "outside the rollout or switched off: the plain section");
        assert.equal(personalIsland({}, undefined), false, "unknown is not live");
    });
});

describe("one personal request per page (§6.8 rule 4)", () => {
    it("the page's widgets come from the published design, in order, once each", () => {
        const zone = [
            section("hero"),
            section("deals_rail", { count: 12, personalize: true }),
            section("offer_grids", { max_grids: 3, keep_shopping: false }),
            section("for_you_rail", { count: 30 }),
            section("for_you_rail", { count: 8 }),
        ];
        assert.deepEqual(pageRecsWidgets(zone), [
            { key: "deals_for_you", count: 12 },
            { key: "offer_cards", count: 3, keep_shopping: false },
            { key: "related_viewed", count: 24 },
        ]);
    });

    it("a section in public mode, or hidden on every device, asks nothing", () => {
        const zone = [
            section("deals_rail", { personalize: false }),
            section("offer_grids", { personalize: false }),
            section("for_you_rail", {}, { mobile: true, desktop: true }),
        ];
        assert.deepEqual(pageRecsWidgets(zone), []);
    });

    it("the body keeps each widget's bounds, the offer cards' switches and the not-interested list", () => {
        assert.deepEqual(cleanWidget({ key: "related_viewed", count: 2 }), { key: "related_viewed", count: 6 });
        assert.deepEqual(cleanWidget({ key: "offer_cards", count: 9, deals_card: false, keep_shopping: true }), {
            key: "offer_cards",
            count: 4,
            deals_card: false,
        });
        assert.equal(cleanWidget({ key: "toString", count: 4 }), null);
        const body = sanitizeRecsBody({
            page: "home",
            widgets: [{ key: "related_viewed", count: 12 }],
            not_interested: [3, 3, -1, 7],
        });
        assert.deepEqual(body?.not_interested, [3, 7]);
    });
});

describe("shopper controls on the device (§8.2, D8)", () => {
    it("not interested: unique positive ids, newest first, capped", () => {
        assert.deepEqual(parseHidden(JSON.stringify([3, 3, "x", -2, 5])), [3, 5]);
        assert.deepEqual(parseHidden("nope"), []);
        assert.deepEqual(addHidden([1, 2], 2), [2, 1]);
        const full = Array.from({ length: HIDDEN_LIMIT }, (_, index) => index + 1);
        assert.equal(addHidden(full, 999).length, HIDDEN_LIMIT);
        assert.equal(addHidden(full, 999)[0], 999);
    });

    it("the switch is on unless turned off, and off never reserves the no-flash slot", () => {
        assert.equal(personalOn(null), true);
        assert.equal(personalOn("0"), false);
        const list = JSON.stringify([
            { id: 1, at: new Date().toISOString() },
            { id: 2, at: new Date().toISOString() },
        ]);
        assert.equal(wantsNoFlash(list), true);
        assert.equal(wantsNoFlash(list, "0"), false);
        assert.match(noFlashScript(), /raayti\.recs_personal/);
    });
});

describe("swap rules for the personal cards and rails", () => {
    const recs = (overrides: Partial<PersonalRecs> = {}): PersonalRecs => ({
        request_id: "r",
        active: true,
        variant: "treatment",
        analyzed: true,
        eligible: true,
        widgets: [{ key: "related_viewed", personal: true, source: "personal", items: [] }],
        ...overrides,
    });

    it("only a live shop's treated visitor with a personal widget swaps", () => {
        assert.ok(liveWidget(recs(), "related_viewed"));
        assert.equal(liveWidget(recs({ variant: "holdout" }), "related_viewed"), null);
        assert.equal(liveWidget(recs({ active: false }), "related_viewed"), null);
        assert.equal(liveWidget(recs(), "offer_cards"), null);
        assert.equal(liveWidget(null, "related_viewed"), null);
    });

    const shopCard = (id: number): OfferCardData => ({
        key: `cat-${id}`,
        categoryId: id,
        title: `c${id}`,
        href: `/c/${id}`,
        tiles: [],
    });

    it("personal cards first, then today's cards for other categories, never more than the fallback shows", () => {
        const personal = [
            { ...shopCard(2), key: "picks-2" },
            { ...shopCard(0), key: "deals", categoryId: null },
        ];
        const merged = mergeOfferCards(personal, [shopCard(1), shopCard(2), shopCard(3), shopCard(4)]);
        assert.deepEqual(
            merged?.map((card) => card.key),
            ["picks-2", "deals", "cat-1", "cat-3"],
        );
        assert.equal(mergeOfferCards([], [shopCard(1)]), null);
        assert.equal(mergeOfferCards(personal, []), null);
    });

    it("the API's cards become drawable cards with honest titles; a card without 4 tiles is dropped", () => {
        const product = (id: number) => ({ id, name: `p${id}`, slug: `p${id}` }) as unknown as CardProduct;
        const item = (id: number) => ({ product: product(id), reasons: ["viewed" as const], category_id: 5 });
        const cards: PersonalCard[] = [
            {
                kind: "keep_shopping",
                category: { id: 5, name: "کفش", slug: "shoes" },
                items: [1, 2, 3, 4].map(item),
                categories: [],
            },
            {
                kind: "picks",
                category: { id: 6, name: "لوازم", slug: null },
                items: [],
                categories: [7, 8, 9, 10].map((id) => ({
                    category: { id, name: `c${id}`, slug: `c${id}` },
                    product: product(id),
                })),
            },
            { kind: "deals", category: null, items: [1, 2, 3].map(item), categories: [] },
        ];
        const out = personalOfferCards(
            cards,
            {
                keepShopping: "ادامهٔ خرید در {category}",
                picks: "منتخب {category} برای شما",
                subtitle: "s",
                deals: "d",
                dealsHref: "/deals",
                priceBand: "{category} زیر {price}",
            },
            {
                category: (c) => `/category/${c.slug ?? c.id}`,
                product: (p) => `/product/${p.slug}`,
                image: () => null,
                percent: () => null,
            },
        );
        assert.equal(out.length, 2, "the 3-tile deals card is dropped");
        assert.deepEqual(out[0], {
            key: "keep_shopping-5",
            categoryId: 5,
            title: "ادامهٔ خرید در کفش",
            subtitle: "s",
            href: "/category/shoes",
            widget: "keep_shopping",
            tiles: [1, 2, 3, 4].map((id) => ({ href: `/product/p${id}`, image: null, alt: `p${id}`, percent: null, recId: id })),
        });
        assert.equal(out[1]!.title, "منتخب لوازم برای شما");
        const headlined = personalOfferCards(
            [
                { ...cards[1]!, headline: "آماده برای ورزش" },
                { ...cards[0]!, headline: "never used on keep shopping" },
            ],
            {
                keepShopping: "ادامهٔ خرید در {category}",
                picks: "منتخب {category} برای شما",
                subtitle: "s",
                deals: "d",
                dealsHref: "/deals",
                priceBand: "{category} زیر {price}",
            },
            {
                category: (c) => `/category/${c.slug ?? c.id}`,
                product: (p) => `/product/${p.slug}`,
                image: () => null,
                percent: () => null,
            },
        );
        assert.deepEqual(
            headlined.map((card) => [card.title, card.subtitle]),
            [
                ["آماده برای ورزش", "s"],
                ["ادامهٔ خرید در کفش", "s"],
            ],
            "the merchant's headline titles a picks card only; the subtitle still names the source",
        );
        assert.equal(out[1]!.href, "/category/6");
        assert.deepEqual(
            out[1]!.tiles.map((tile) => tile.label),
            ["c7", "c8", "c9", "c10"],
        );
    });
});

describe("public lists (W1–W3, W12)", () => {
    it("cards come back in the list's order", () => {
        assert.deepEqual(
            orderByIds([{ id: 3 }, { id: 1 }, { id: 2 }], [2, 9, 3, 1]).map((p) => p.id),
            [2, 3, 1],
        );
    });

    it("'Frequently bought together' needs 2 shown co-purchase items", () => {
        assert.equal(isBoughtTogether([1, 2, 3], new Set([2])), false);
        assert.equal(isBoughtTogether([1, 2, 3], new Set([2, 3])), true);
        assert.equal(isBoughtTogether([1], new Set([2, 3])), false, "items not shown don't count");
    });

    it("complete your cart: lines' complements summed, cheap add-ons boosted, cart items out, 2–6 items", () => {
        const prices: Record<number, number> = { 10: 900_000, 11: 100_000, 12: 400_000, 13: 50_000, 14: 300_000 };
        const ranked = rankCartComplements(
            [
                { price: 1_000_000, complements: [10, 11, 1] },
                { price: 200_000, complements: [12, 11] },
            ],
            new Set([1]),
            (id) => prices[id],
        );
        assert.equal(ranked[0], 11, "named by both lines, and a cheap add-on");
        assert.ok(!ranked.includes(1));
        assert.deepEqual(new Set(ranked), new Set([10, 11, 12]));
        assert.deepEqual(
            rankCartComplements([{ price: 1, complements: [10] }], new Set(), (id) => prices[id]),
            [],
            "below 2: hidden",
        );
        assert.deepEqual(
            rankCartComplements([{ price: 1, complements: [10, 11, 12, 13, 14, 15, 16, 17] }], new Set(), () => 1).length,
            6,
        );
        assert.deepEqual(
            rankCartComplements([{ price: 1, complements: [10, 99] }], new Set(), (id) => prices[id]),
            [],
            "unshowable ids drop",
        );
    });

    it("public widgets beacon with the variant none and the source public", () => {
        const decision = buildRecEvents({
            body: {
                k: "r",
                imp: [{ widget: "similar", source: "public", variant: "none", viewable: true }],
                ev: [{ kind: "click", widget: "cart_complements", source: "public", variant: "none", product_id: 4 }],
            },
            get: (name) => (name === "user-agent" ? "Mozilla/5.0 (Linux; Android 10) Chrome/124.0 Mobile Safari/537.36" : null),
            visitorId: null,
        });
        assert.deepEqual(decision, {
            kind: "record",
            payload: {
                impressions: [{ widget: "similar", source: "public", variant: "none", viewable: true }],
                events: [{ kind: "click", widget: "cart_complements", source: "public", variant: "none", product_id: 4 }],
            },
        });
        const armNone = buildRecEvents({
            body: { k: "r", arm: { variant: "none", eligible: true, analyzed: true }, adds: 1 },
            get: (name) => (name === "user-agent" ? "Mozilla/5.0 (Linux; Android 10) Chrome/124.0 Mobile Safari/537.36" : null),
            visitorId: null,
        });
        assert.equal(armNone.kind, "record");
        assert.equal(armNone.kind === "record" ? armNone.payload.arm : null, undefined, "an arm is never `none`");
    });
});
