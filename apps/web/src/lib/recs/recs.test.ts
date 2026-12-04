import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { buildRecEvents, isRecsBeacon } from "#/lib/audience/recs-beacon";
import type { CardProduct } from "#/lib/client/card-product";
import type { PersonalRecs } from "#/lib/client/use-personal-recs";
import { personalSwap } from "#/templates/bazaar/home/personal-swap";

import { addPurchases, NO_FLASH_MIN_VIEWS, parsePurchases, wantsNoFlash } from "./device";
import { buildRecBeacon } from "./measure";
import { hasSeeds, sanitizeRecsBody } from "./request";

const NOW = new Date("2026-12-04T12:00:00Z");
const noHeaders =
    (headers: Record<string, string> = {}) =>
    (name: string) =>
        headers[name] ?? null;
const ANDROID = {
    "user-agent":
        "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36",
};

describe("the device's purchase list (§4.7)", () => {
    it("keeps 60 days, one entry per product, newest first", () => {
        const old = new Date(NOW.getTime() - 61 * 86_400_000).toISOString();
        const raw = JSON.stringify([
            { id: 1, at: NOW.toISOString() },
            { id: 2, at: old },
            { id: 1, at: NOW.toISOString() },
            { id: "x" },
        ]);
        assert.deepEqual(parsePurchases(raw, NOW), [{ id: 1, at: NOW.toISOString() }]);
        assert.deepEqual(parsePurchases("not json", NOW), []);
        const next = addPurchases([{ id: 1, at: old }], [3, 1, 3, -1], NOW);
        assert.deepEqual(
            next.map((entry) => entry.id),
            [3, 1],
        );
        assert.equal(next[1]!.at, NOW.toISOString(), "a re-bought product moves to now");
    });

    it("the no-flash rule needs at least two viewed products", () => {
        const list = (n: number) => JSON.stringify(Array.from({ length: n }, (_, i) => ({ id: i + 1, at: NOW.toISOString() })));
        assert.equal(wantsNoFlash(list(NO_FLASH_MIN_VIEWS - 1)), false);
        assert.equal(wantsNoFlash(list(NO_FLASH_MIN_VIEWS)), true);
        assert.equal(wantsNoFlash(null), false);
    });
});

describe("the personal request body (§6.8)", () => {
    it("keeps closed widget keys, bounded counts and valid seeds only", () => {
        const body = sanitizeRecsBody({
            page: "home",
            widgets: [
                { key: "deals_for_you", count: 40 },
                { key: "deals_for_you", count: 8 },
                { key: "nope", count: 8 },
            ],
            viewed: [
                { id: 5, at: NOW.toISOString() },
                { id: 5, at: NOW.toISOString() },
                { id: 0, at: "x" },
            ],
            cart: [1, 1, -2, 3.5],
            purchased: "nope",
            shown_recent: 99,
        });
        assert.deepEqual(body, {
            page: "home",
            widgets: [{ key: "deals_for_you", count: 16 }],
            viewed: [{ id: 5, at: NOW.toISOString() }],
            cart: [1],
            purchased: [],
            not_interested: [],
            shown_recent: 24,
        });
        assert.equal(sanitizeRecsBody({ page: "cart", widgets: [{ key: "deals_for_you", count: 8 }] }), null);
        assert.equal(sanitizeRecsBody({ page: "home", widgets: [] }), null);
    });

    it("a guest with no views and no cart never asks", () => {
        assert.equal(hasSeeds({ viewed: [], cart: [] }), false);
        assert.equal(hasSeeds({ viewed: [], cart: [1] }), true);
    });
});

describe("the recommendation beacon (§5.3)", () => {
    it("the browser sends nothing when there is nothing to report", () => {
        assert.equal(buildRecBeacon({ arm: null, impressions: [], events: [], adds: 0 }, false), null);
        const body = buildRecBeacon(
            {
                arm: { variant: "holdout", eligible: true, analyzed: true },
                impressions: [{ widget: "deals_for_you", source: "fallback", variant: "holdout", viewable: true }],
                events: [],
                adds: 99,
            },
            false,
        );
        assert.deepEqual(body, {
            k: "r",
            wd: false,
            arm: { variant: "holdout", eligible: true, analyzed: true },
            imp: [{ widget: "deals_for_you", source: "fallback", variant: "holdout", viewable: true }],
            adds: 50,
        });
    });

    it("the BFF keeps only well-formed entries and drops bots, automation and prefetches", () => {
        assert.equal(isRecsBeacon({ k: "r" }), true);
        assert.equal(isRecsBeacon({ k: "v" }), false);
        const decision = buildRecEvents({
            body: {
                k: "r",
                arm: { variant: "treatment", eligible: false, analyzed: true },
                imp: [
                    { widget: "deals_for_you", source: "personal", variant: "treatment", viewable: true },
                    { widget: "other", source: "personal", variant: "treatment" },
                ],
                ev: [
                    {
                        kind: "click",
                        widget: "deals_for_you",
                        source: "personal",
                        variant: "treatment",
                        product_id: 9,
                        position: 2,
                        request_id: "not-a-uuid",
                    },
                    { kind: "buy", widget: "deals_for_you", source: "personal", variant: "treatment", product_id: 9 },
                ],
                adds: 2,
            },
            get: noHeaders(ANDROID),
            visitorId: "abcdefghijklmnopqrstuv",
        });
        assert.deepEqual(decision, {
            kind: "record",
            payload: {
                visitor_id: "abcdefghijklmnopqrstuv",
                arm: { eligible: false },
                impressions: [{ widget: "deals_for_you", source: "personal", variant: "treatment", viewable: true }],
                events: [
                    {
                        kind: "click",
                        widget: "deals_for_you",
                        source: "personal",
                        variant: "treatment",
                        product_id: 9,
                        position: 2,
                    },
                ],
                cart_adds: 2,
            },
        });
        assert.equal(
            buildRecEvents({ body: { k: "r", adds: 1, wd: true }, get: noHeaders(ANDROID), visitorId: null }).kind,
            "drop",
        );
        assert.equal(
            buildRecEvents({ body: { k: "r", adds: 1 }, get: noHeaders({ "user-agent": "Googlebot/2.1" }), visitorId: null })
                .kind,
            "drop",
        );
        assert.equal(buildRecEvents({ body: { k: "r" }, get: noHeaders(ANDROID), visitorId: null }).kind, "drop", "empty");
    });

    it("never forwards the client's arm; adds the GPC / DNT preference for the API to decide", () => {
        const forged = buildRecEvents({
            body: { k: "r", arm: { variant: "holdout", eligible: true, analyzed: true } },
            get: noHeaders({ ...ANDROID, "sec-gpc": "1" }),
            visitorId: "abcdefghijklmnopqrstuv",
        });
        assert.deepEqual(forged, {
            kind: "record",
            payload: { visitor_id: "abcdefghijklmnopqrstuv", arm: { eligible: true }, no_tracking: true },
        });
        const dnt = buildRecEvents({ body: { k: "r", adds: 1 }, get: noHeaders({ ...ANDROID, dnt: "1" }), visitorId: null });
        assert.equal(dnt.kind === "record" ? dnt.payload.no_tracking : null, true);
        const plain = buildRecEvents({ body: { k: "r", adds: 1 }, get: noHeaders(ANDROID), visitorId: null });
        assert.equal(plain.kind === "record" ? plain.payload.no_tracking : null, undefined);
    });
});

describe("swap only when full (D9)", () => {
    const card = (id: number, onSale = true) => ({ id, on_sale: onSale }) as unknown as CardProduct;
    const recs = (overrides: Partial<PersonalRecs> = {}, items = [1, 2, 3, 4].map((id) => card(id))): PersonalRecs => ({
        request_id: "r",
        active: true,
        variant: "treatment",
        analyzed: true,
        eligible: true,
        widgets: [
            {
                key: "deals_for_you",
                personal: true,
                source: "personal",
                items: items.map((product, index) => ({
                    product,
                    reasons: index === 0 ? ["viewed", "price_drop"] : ["in_category"],
                    category_id: null,
                })),
            },
        ],
        ...overrides,
    });

    it("swaps a treated, eligible visitor's full list, cut to the fallback's length", () => {
        const swap = personalSwap(recs(), "deals_for_you", 3);
        assert.deepEqual(
            swap?.products.map((product) => product.id),
            [1, 2, 3],
        );
        assert.deepEqual([...swap!.priceDrops], [1]);
    });

    it("keeps the fallback for the holdout, an inactive shop, a short list or nothing to fill", () => {
        assert.equal(personalSwap(recs({ variant: "holdout" }), "deals_for_you", 3), null);
        assert.equal(personalSwap(recs({ active: false, variant: null }), "deals_for_you", 3), null);
        assert.equal(personalSwap(recs(), "deals_for_you", 5), null, "4 items cannot fill 5 slots");
        assert.equal(
            personalSwap(recs({}, [card(1), card(2, false), card(3)]), "deals_for_you", 3),
            null,
            "only live deals count",
        );
        assert.equal(personalSwap(recs(), "deals_for_you", 0), null);
        assert.equal(personalSwap(null, "deals_for_you", 3), null);
    });
});

/**
 * PR-10 / §8.2: no personal-widget copy may promise a personal price or exclusivity. The deals band's
 * personal mode always uses the platform's tested title.
 */
describe("personal-widget copy never promises a personal price", () => {
    const FORBIDDEN = ["مخصوص شما", "ویژهٔ شما", "ویژه شما", "فقط برای شما", "exclusive", "just for you", "only for you"];
    const root = path.resolve(import.meta.dirname, "../../..");
    const strings = (value: unknown): string[] =>
        typeof value === "string" ? [value] : value && typeof value === "object" ? Object.values(value).flatMap(strings) : [];

    for (const locale of ["fa", "en"]) {
        it(`bazaar (${locale}): every personal widget and the product-page lists`, () => {
            const home = JSON.parse(readFileSync(path.join(root, `messages/bazaar/${locale}/home.json`), "utf8")) as Record<
                string,
                unknown
            >;
            const pdp = JSON.parse(readFileSync(path.join(root, `messages/bazaar/${locale}/pdp.json`), "utf8")) as Record<
                string,
                unknown
            >;
            const read = (area: string) =>
                JSON.parse(readFileSync(path.join(root, `messages/bazaar/${locale}/${area}.json`), "utf8")) as Record<
                    string,
                    Record<string, unknown>
                >;
            const catalog = read("catalog");
            const checkout = read("checkout");
            const texts = strings([
                home.dealsForYou,
                home.forYou,
                home.personalCards,
                home.recsControls,
                pdp.recs,
                catalog.shortcuts,
                checkout.result?.nextOrder,
                checkout.result?.nextOrderSubtitle,
            ]);
            assert.ok(texts.length >= 30);
            for (const text of texts)
                for (const phrase of FORBIDDEN) assert.ok(!text.toLowerCase().includes(phrase), `${text} ∋ ${phrase}`);
        });

        it(`composer (${locale}): the personal-mode switch`, () => {
            const sections = JSON.parse(
                readFileSync(path.join(root, `messages/composer/${locale}/sections-home.json`), "utf8"),
            ) as {
                kit: { fields: Record<string, string> };
            };
            const f = sections.kit.fields;
            const texts = [
                f.personalize,
                f.personalize_help,
                f.personalize_cards_help,
                f.keep_shopping,
                f.deals_card,
                f.deals_card_help,
                f.price_band,
                f.price_band_help,
            ];
            for (const text of texts) {
                assert.ok(text);
                for (const phrase of FORBIDDEN) assert.ok(!text!.toLowerCase().includes(phrase), `${text} ∋ ${phrase}`);
            }
        });
    }
});
