import cache from "@adonisjs/cache/services/main";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import { NEIGHBOR_KIND, NEIGHBOR_SOURCE } from "#services/recs/blend";
import { readPhase2Gates } from "#services/recs/gates";
import { assignVisitorArm, setRolloutPercent } from "#services/recs/rollout";
import { runShopGatesIfDue, runShopStats } from "#services/recs/runner";
import SettingsService from "#services/settings_service";
import env from "#start/env";
import { signedBeacon } from "#tests/helpers/audience";
import {
    clearRecsFixtures,
    createBrand,
    createShopProduct,
    ensureOtherTenant,
    inTenant,
    OTHER_TENANT_ID,
} from "#tests/helpers/recs";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";
import { truncateAndCleanup } from "#tests/helpers/truncate";

/**
 * The Phase 2 personal widgets of `POST /storefront/recs/personal` (`docs/recommendations.md` §3.4 W7,
 * W10, W11, W13, W19; §4.1; §4.8): the "{category} under {price}" card, Popular in your categories and
 * Picked for you behind the harness gate, a category page's shortcuts, For your next order.
 */

const PERSONAL = "/api/v1/storefront/recs/personal";
const SALT = "recs-test-salt-0123456789abcdef";
const admin = () => db.connection("postgres_admin");

type Item = { product: { id: number; price?: unknown }; reasons: string[] };
type Card = { kind: string; price_max: number | null; category: { id: number } | null; items: Item[] };
type Widget = {
    key: string;
    personal: boolean;
    source: string;
    items: Item[];
    cards?: Card[];
    categories?: Array<{ id: number; name: string }>;
    chips?: Array<{ kind: string; id: number; name: string; slug: string | null; count: number }>;
    basis?: string;
};

async function priced(prices: number[]): Promise<number[]> {
    const ids: number[] = [];
    for (const price of prices) ids.push(await createShopProduct(TEST_TENANT_ID, { regularPrice: price }));
    return ids;
}

async function products(count: number): Promise<number[]> {
    return priced(Array.from({ length: count }, (_, i) => 1_000_000 + i * 70_000));
}

async function category(productIds: number[], parentId: number | null = null, name = "دسته"): Promise<number> {
    const [row] = (await admin()
        .table("product_categories")
        .insert({ tenant_id: TEST_TENANT_ID, parent_id: parentId })
        .returning("id")) as Array<{ id: number }>;
    const id = Number(row!.id);
    await admin()
        .table("product_category_translations")
        .insert({ tenant_id: TEST_TENANT_ID, category_id: id, locale: "fa", name, slug: `cat-${id}` });
    if (productIds.length > 0) {
        await admin()
            .table("product_category_links")
            .insert(productIds.map((productId) => ({ tenant_id: TEST_TENANT_ID, product_id: productId, category_id: id })));
    }
    return id;
}

async function neighbors(productId: number, kind: keyof typeof NEIGHBOR_KIND, ids: number[]) {
    await admin()
        .table("product_neighbors")
        .insert({
            tenant_id: TEST_TENANT_ID,
            product_id: productId,
            kind: NEIGHBOR_KIND[kind],
            neighbor_ids: ids,
            scores: ids.map((_, index) => 1 - index / 30),
            sources: ids.map(() => (kind === "goes_with" ? NEIGHBOR_SOURCE.co_buy : NEIGHBOR_SOURCE.content)),
            support: 0,
            computed_at: new Date(),
        });
}

async function openGates(open: { popular?: boolean; picked?: boolean }) {
    const read = (value: boolean | undefined) => ({ open: value === true, reason: "manual", ndcg: 0, baseline: 0, events: 0 });
    await admin()
        .table("rec_shop_state")
        .insert({
            tenant_id: TEST_TENANT_ID,
            tier: 0,
            counts: JSON.stringify({
                gates: {
                    evaluated_at: new Date().toISOString(),
                    popular_in_categories: read(open.popular),
                    picked_for_you: read(open.picked),
                },
            }),
        });
}

async function pop(values: Map<number, number>) {
    let rank = 0;
    for (const [productId, value] of [...values].sort((a, b) => b[1] - a[1])) {
        rank += 1;
        await admin().table("product_stats").insert({
            tenant_id: TEST_TENANT_ID,
            product_id: productId,
            pop: value,
            sold: 0,
            trend: 0,
            buyers_90d: 0,
            visitors_7d: 0,
            views_30d: 0,
            units_30d: 0,
            popularity_rank: rank,
            computed_at: new Date(),
        });
    }
}

const viewed = (ids: number[], at = new Date()) =>
    ids.map((id, index) => ({ id, at: new Date(at.getTime() - index * 60_000).toISOString() }));

function widgetOf(response: { body(): { data: { widgets: Array<{ key: string }> } } }, key: string): Widget {
    return response.body().data.widgets.find((widget) => widget.key === key) as unknown as Widget;
}

function visitorIn(variant: "treatment" | "holdout"): string {
    for (let i = 0; i < 10_000; i += 1) {
        const id = `recsVisitor${String(i).padStart(11, "0")}`;
        if (assignVisitorArm({ visitorId: id, salt: SALT }).variant === variant) return id;
    }
    throw new Error("no visitor found");
}

/** 12 prices spread over 20× (p90 / p10 ≈ 10.9); the lower median is 640,000 Rial = 64,000 Toman. */
const SPREAD = [
    150_000, 220_000, 310_000, 480_000, 520_000, 640_000, 780_000, 900_000, 1_200_000, 1_600_000, 2_400_000, 3_100_000,
];

test.group("Recs — Phase 2 personal widgets (W7, W10, W11, W13, W19)", (group) => {
    group.each.setup(async () => {
        const cleanup = await truncateAndCleanup();
        await clearRecsFixtures();
        await admin().from("product_categories").whereIn("tenant_id", [TEST_TENANT_ID, OTHER_TENANT_ID]).delete();
        await ensureOtherTenant();
        await new SettingsService().clearCache();
        await cache.clear();
        await setRolloutPercent(100);
        env.set("RECS_EXPERIMENT_SALT", "");
        return async () => {
            env.set("RECS_EXPERIMENT_SALT", "");
            await admin().from("product_categories").whereIn("tenant_id", [TEST_TENANT_ID, OTHER_TENANT_ID]).delete();
            await cleanup();
        };
    });

    test("price band: the median rounded up in the display currency, every tile at or under it", async ({ client, assert }) => {
        const shop = await priced(SPREAD);
        const categoryId = await category(shop, null, "کفش");
        const response = await signedBeacon(client.post(PERSONAL), {
            page: "home",
            widgets: [{ key: "offer_cards", count: 2, keep_shopping: false, deals_card: false }],
            viewed: viewed([shop[10]!, shop[11]!]),
        });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const card = widgetOf(response, "offer_cards").cards!.find((entry) => entry.kind === "price_band");
        assert.exists(card, "a category with a real price spread gets the price-band card");
        assert.equal(card!.category!.id, categoryId);
        assert.equal(card!.price_max, 640_000, "64,000 Toman: the lower median, already round");
        assert.lengthOf(card!.items, 4);
        for (const item of card!.items)
            assert.include(shop.slice(0, 6), item.product.id, "every tile is at or under the threshold");
        assert.isFalse(
            card!.items.some((item) => [shop[10], shop[11]].includes(item.product.id)),
            "the shopper's own (expensive) views never move the threshold",
        );
    });

    test("price band: the merchant's threshold wins; switched off or a narrow spread → a picks card instead", async ({
        client,
        assert,
    }) => {
        const shop = await priced(SPREAD);
        const categoryId = await category(shop, null, "کیف");
        const request = {
            page: "home",
            widgets: [{ key: "offer_cards", count: 1, keep_shopping: false, deals_card: false }],
            viewed: viewed([shop[0]!, shop[1]!]),
        };
        await admin()
            .table("rec_category_settings")
            .insert({ tenant_id: TEST_TENANT_ID, category_id: categoryId, price_band_threshold: 995_000 });
        const merchant = widgetOf(await signedBeacon(client.post(PERSONAL), request), "offer_cards").cards![0]!;
        assert.equal(merchant.kind, "price_band");
        assert.equal(merchant.price_max, 1_000_000, "99,500 Toman rounds up to 100,000");
        for (const item of merchant.items) assert.include(shop.slice(0, 8), item.product.id);

        await admin()
            .from("rec_category_settings")
            .where({ tenant_id: TEST_TENANT_ID, category_id: categoryId })
            .update({ price_band_enabled: false });
        const off = widgetOf(await signedBeacon(client.post(PERSONAL), request), "offer_cards").cards![0]!;
        assert.equal(off.kind, "picks", "the merchant switched the band off: the slot is a picks card");

        const narrow = await priced(Array.from({ length: 10 }, (_, i) => 1_000_000 + i * 50_000));
        await category(narrow, null, "یکسان");
        /** The shop's category facts are cached (busted by real category writes, not by this direct insert). */
        await cache.clear();
        const flat = await signedBeacon(client.post(PERSONAL), {
            ...request,
            widgets: [{ key: "offer_cards", count: 1, keep_shopping: false, deals_card: false, price_band: true }],
            viewed: viewed([narrow[0]!, narrow[1]!]),
        });
        assert.notEqual(widgetOf(flat, "offer_cards").cards![0]!.kind, "price_band", "a spread under 2.5× gets no band");

        const toggled = await signedBeacon(client.post(PERSONAL), {
            page: "home",
            widgets: [{ key: "offer_cards", count: 1, keep_shopping: false, deals_card: false, price_band: false }],
            viewed: viewed([shop[0]!, shop[1]!]),
        });
        assert.equal(widgetOf(toggled, "offer_cards").cards![0]!.kind, "picks", "the Composer switch turns price bands off");
    });

    test("popular in your categories: fallback while the harness gate is closed; open → the top two categories in turns", async ({
        client,
        assert,
    }) => {
        const shoes = await products(10);
        const bags = await products(10);
        await category(shoes, null, "کفش");
        await category(bags, null, "کیف");
        await pop(new Map([...shoes, ...bags].map((id, index) => [id, 100 - index])));
        const request = {
            page: "home",
            widgets: [{ key: "popular_in_categories", count: 8 }],
            viewed: viewed([shoes[8]!, shoes[9]!, bags[8]!, bags[9]!]),
        };
        const closed = await signedBeacon(client.post(PERSONAL), request);
        closed.assertStatus(200);
        closed.assertAgainstApiSpec();
        assert.isFalse(widgetOf(closed, "popular_in_categories").personal, "no harness evidence yet: the public rail stays");

        await openGates({ popular: true });
        const open = await signedBeacon(client.post(PERSONAL), request);
        open.assertStatus(200);
        open.assertAgainstApiSpec();
        const widget = widgetOf(open, "popular_in_categories");
        assert.isTrue(widget.personal);
        assert.lengthOf(widget.categories!, 2);
        assert.sameMembers(
            widget.categories!.map((label) => label.name),
            ["کفش", "کیف"],
        );
        const ids = widget.items.map((item) => item.product.id);
        assert.lengthOf(ids, 8);
        const from = (id: number) => (shoes.includes(id) ? "shoes" : "bags");
        assert.notEqual(from(ids[0]!), from(ids[1]!), "the two categories alternate");
        assert.equal(
            ids[0],
            widget.categories![0]!.name === "کفش" ? shoes[0] : bags[0],
            "each list starts with its most popular item",
        );
    });

    test("picked for you: needs 3 distinct products with evidence; open gate → a capped, calibrated list", async ({
        client,
        assert,
    }) => {
        const shop = await products(14);
        await category(shop, null, "لوازم");
        await neighbors(shop[0]!, "similar", shop.slice(5, 12));
        await openGates({ picked: true });
        const two = await signedBeacon(client.post(PERSONAL), {
            page: "home",
            widgets: [{ key: "picked_for_you", count: 8 }],
            viewed: viewed([shop[0]!, shop[1]!]),
        });
        assert.isFalse(widgetOf(two, "picked_for_you").personal, "two products are not enough evidence");

        const three = await signedBeacon(client.post(PERSONAL), {
            page: "home",
            widgets: [{ key: "picked_for_you", count: 8 }],
            viewed: viewed([shop[0]!, shop[1]!, shop[2]!]),
            not_interested: [shop[5]],
        });
        three.assertStatus(200);
        three.assertAgainstApiSpec();
        const widget = widgetOf(three, "picked_for_you");
        assert.isTrue(widget.personal);
        const ids = widget.items.map((item) => item.product.id);
        assert.lengthOf(ids, 8);
        assert.notInclude(ids, shop[5], "not interested is never shown");
        for (const seed of [shop[0], shop[1], shop[2]]) assert.notInclude(ids, seed, "the shopper's own views are not picks");
        assert.equal(widget.items[0]!.reasons[0], "related", "W9's candidates lead");
    });

    test("category shortcuts: child categories and brands the shopper viewed twice, only with 4+ products behind them", async ({
        client,
        assert,
    }) => {
        const own = await products(6);
        const root = await category(own, null, "موبایل");
        const kids: number[] = [];
        const childProducts: number[][] = [];
        for (let i = 0; i < 3; i += 1) {
            const ids = await products(5);
            childProducts.push(ids);
            kids.push(await category(ids, root, `زیر ${i}`));
        }
        const brand = await createBrand(TEST_TENANT_ID, own.slice(0, 5));
        await admin()
            .table("product_brand_translations")
            .insert({ tenant_id: TEST_TENANT_ID, brand_id: brand, locale: "fa", name: "سامسونگ", slug: `samsung-${brand}` });
        const response = await signedBeacon(client.post(PERSONAL), {
            page: "category",
            widgets: [{ key: "category_shortcuts", count: 4, category_id: root }],
            viewed: viewed([childProducts[1]![0]!, childProducts[1]![1]!, own[0]!, own[1]!, childProducts[2]![0]!]),
        });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const widget = widgetOf(response, "category_shortcuts");
        assert.isTrue(widget.personal);
        assert.deepEqual(
            widget.chips!.map((chip) => [chip.kind, chip.id]),
            [
                ["category", kids[1]],
                ["brand", brand],
            ],
            "one view in a child is curiosity, two are an interest",
        );
        assert.equal(widget.chips![1]!.name, "سامسونگ");
        assert.equal(widget.chips![1]!.count, 5);
        assert.lengthOf(widget.items, 0);

        const foreign = await signedBeacon(client.post(PERSONAL), {
            page: "category",
            widgets: [{ key: "category_shortcuts", count: 4, category_id: 999_999_999 }],
            viewed: viewed([own[0]!, own[1]!]),
        });
        assert.isFalse(widgetOf(foreign, "category_shortcuts").personal, "an unknown category gets no chips");
    });

    test("for your next order: complements of what was just bought, never the purchase; else related to the views", async ({
        client,
        assert,
    }) => {
        const [phone, other, seen] = await products(3);
        const extras = await products(10);
        await admin()
            .table("product_cross_sells")
            .insert({ tenant_id: TEST_TENANT_ID, product_id: phone, related_product_id: extras[0], position: 0 });
        await neighbors(phone!, "goes_with", [other!, ...extras.slice(1, 5)]);
        const response = await signedBeacon(client.post(PERSONAL), {
            page: "checkout_success",
            widgets: [{ key: "next_order", count: 6, anchor_ids: [phone, other] }],
            purchased: [phone, other],
        });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const widget = widgetOf(response, "next_order");
        assert.isTrue(widget.personal, "a purchase alone (no browsing seeds) is enough");
        assert.equal(widget.basis, "purchase");
        const ids = widget.items.map((item) => item.product.id);
        assert.equal(ids[0], extras[0], "the merchant's cross-sell leads");
        assert.notInclude(ids, phone);
        assert.notInclude(ids, other, "what was just bought is never suggested");
        assert.deepEqual(widget.items[0]!.reasons, ["complement"]);

        await neighbors(seen!, "similar", extras);
        const views = await signedBeacon(client.post(PERSONAL), {
            page: "checkout_success",
            widgets: [{ key: "next_order", count: 6, anchor_ids: [other] }],
            viewed: viewed([seen!]),
        });
        views.assertStatus(200);
        views.assertAgainstApiSpec();
        const fallback = widgetOf(views, "next_order");
        assert.isTrue(fallback.personal);
        assert.equal(fallback.basis, "views", "no complements: related to the shopper's views");
    });

    test("a held-out visitor gets the fallback for the Phase 2 widgets too", async ({ client, assert }) => {
        env.set("RECS_EXPERIMENT_SALT", SALT);
        const [phone] = await products(1);
        const extras = await products(6);
        await neighbors(phone!, "goes_with", extras);
        const response = await signedBeacon(client.post(PERSONAL), {
            page: "checkout_success",
            visitor_id: visitorIn("holdout"),
            widgets: [{ key: "next_order", count: 4, anchor_ids: [phone] }],
        });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        assert.deepInclude(response.body().data, { variant: "holdout", eligible: true });
        assert.isFalse(widgetOf(response, "next_order").personal);
    });

    test("the harness gate: evaluated weekly by the nightly run, closed on thin data, kept across stats runs", async ({
        assert,
    }) => {
        await products(4);
        const first = await runShopGatesIfDue(TEST_TENANT_ID);
        assert.exists(first, "never evaluated: due tonight");
        assert.equal(first!.popular_in_categories!.reason, "too_few_events");
        assert.isFalse(first!.picked_for_you!.open);
        assert.isNull(await runShopGatesIfDue(TEST_TENANT_ID), "evaluated this week: not due again");
        await runShopStats(TEST_TENANT_ID);
        const kept = await inTenant(TEST_TENANT_ID, () => readPhase2Gates());
        assert.equal(kept.evaluated_at, first!.evaluated_at, "the nightly stats merge into the counts, never drop the gate");
        assert.isNull(await runShopGatesIfDue(OTHER_TENANT_ID).then((gates) => (gates?.picked_for_you?.open ? gates : null)));
    });
});
