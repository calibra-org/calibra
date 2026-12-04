import cache from "@adonisjs/cache/services/main";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import { NEIGHBOR_KIND, NEIGHBOR_SOURCE } from "#services/recs/blend";
import { assignVisitorArm, setRolloutPercent } from "#services/recs/rollout";
import SettingsService from "#services/settings_service";
import env from "#start/env";
import { signedBeacon } from "#tests/helpers/audience";
import { clearRecsFixtures, createShopProduct, ensureOtherTenant, OTHER_TENANT_ID } from "#tests/helpers/recs";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";
import { truncateAndCleanup } from "#tests/helpers/truncate";

/**
 * The Phase 1 personal widgets of `POST /storefront/recs/personal` (`docs/recommendations.md` §3.4
 * W5, W6, W8 card, W9; §4.8; D13): related to items you viewed, the personal offer cards, the shared
 * page dedupe and "not interested".
 */

const PERSONAL = "/api/v1/storefront/recs/personal";
const SALT = "recs-test-salt-0123456789abcdef";
const admin = () => db.connection("postgres_admin");

type Item = { product: { id: number }; reasons: string[] };
type Card = {
    kind: string;
    category: { id: number; name: string } | null;
    items: Item[];
    categories: Array<{ category: { id: number } }>;
};

async function products(count: number, options: { sale?: boolean } = {}): Promise<number[]> {
    const ids: number[] = [];
    for (let i = 0; i < count; i += 1) {
        ids.push(
            await createShopProduct(TEST_TENANT_ID, {
                regularPrice: 1_000_000 + i * 70_000,
                salePrice: options.sale ? 800_000 + i * 56_000 : null,
            }),
        );
    }
    return ids;
}

/** A named category (fa translation), optionally under a parent, with products linked to it directly. */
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

async function similarList(productId: number, ids: number[]) {
    await admin()
        .table("product_neighbors")
        .insert({
            tenant_id: TEST_TENANT_ID,
            product_id: productId,
            kind: NEIGHBOR_KIND.similar,
            neighbor_ids: ids,
            scores: ids.map((_, index) => 1 - index / 30),
            sources: ids.map(() => NEIGHBOR_SOURCE.content),
            support: 0,
            computed_at: new Date(),
        });
}

const viewed = (ids: number[], at = new Date()) =>
    ids.map((id, index) => ({ id, at: new Date(at.getTime() - index * 60_000).toISOString() }));

function widgetOf(response: { body(): { data: { widgets: Array<{ key: string }> } } }, key: string) {
    return response.body().data.widgets.find((widget) => widget.key === key) as unknown as {
        personal: boolean;
        source: string;
        items: Item[];
        cards?: Card[];
        seed?: { id: number; name: string | null } | null;
    };
}

function visitorIn(variant: "treatment" | "holdout"): string {
    for (let i = 0; i < 10_000; i += 1) {
        const id = `recsVisitor${String(i).padStart(11, "0")}`;
        if (assignVisitorArm({ visitorId: id, salt: SALT }).variant === variant) return id;
    }
    throw new Error("no visitor found");
}

test.group("Recs — personal widgets: related to items you viewed, offer cards (W5, W6, W8 card, W9)", (group) => {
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

    test("a malformed widget request is a 422", async ({ client }) => {
        (
            await signedBeacon(client.post(PERSONAL), { page: "home", widgets: [{ key: "recently_viewed", count: 6 }] })
        ).assertStatus(422);
        (await signedBeacon(client.post(PERSONAL), { page: "home", widgets: [{ key: "offer_cards", count: 0 }] })).assertStatus(
            422,
        );
    });

    test("related to items you viewed: the newest views' similar lists, recency-weighted, seeds left out", async ({
        client,
        assert,
    }) => {
        const [a, b] = await products(2);
        const near = await products(10);
        await similarList(a!, [b!, ...near.slice(0, 8)]);
        const response = await signedBeacon(client.post(PERSONAL), {
            page: "home",
            widgets: [{ key: "related_viewed", count: 8 }],
            viewed: viewed([a!, b!]),
        });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const widget = widgetOf(response, "related_viewed");
        assert.isTrue(widget.personal);
        const ids = widget.items.map((item) => item.product.id);
        assert.lengthOf(ids, 8);
        assert.notInclude(ids, a);
        assert.notInclude(ids, b, "a seed is never recommended back");
        assert.deepEqual(widget.items[0]!.reasons, ["related"]);
        assert.deepEqual(widget.seed, { id: a!, name: widget.seed!.name }, "one view carries the list: the single-seed title");
        assert.isString(widget.seed!.name);
    });

    test("related to items you viewed: below 6 it falls back; cart and not-interested items are left out", async ({
        client,
        assert,
    }) => {
        const [a, b] = await products(2);
        const near = await products(9);
        await similarList(a!, near.slice(0, 5));
        await similarList(b!, near.slice(5));
        const short = await signedBeacon(client.post(PERSONAL), {
            page: "home",
            widgets: [{ key: "related_viewed", count: 6 }],
            viewed: viewed([a!]),
        });
        short.assertStatus(200);
        assert.isFalse(widgetOf(short, "related_viewed").personal, "5 neighbours never make a half-empty rail");

        const both = await signedBeacon(client.post(PERSONAL), {
            page: "home",
            widgets: [{ key: "related_viewed", count: 6 }],
            viewed: viewed([a!, b!]),
            cart: [near[0]],
            not_interested: [near[1]],
        });
        both.assertStatus(200);
        const widget = widgetOf(both, "related_viewed");
        assert.isTrue(widget.personal);
        const ids = widget.items.map((item) => item.product.id);
        assert.notInclude(ids, near[0]);
        assert.notInclude(ids, near[1]);
        assert.isNull(widget.seed, "two views share the list: the plain title");

        const hidden = await signedBeacon(client.post(PERSONAL), {
            page: "home",
            widgets: [{ key: "related_viewed", count: 6 }],
            viewed: viewed([a!, b!]),
            not_interested: [b],
        });
        assert.isFalse(widgetOf(hidden, "related_viewed").personal, "a not-interested view is no seed");
    });

    test("offer cards: keep shopping for the top category (viewed, not bought), topped up with neighbours", async ({
        client,
        assert,
    }) => {
        const shop = await products(10);
        const categoryId = await category(shop, null, "کفش");
        await similarList(shop[0]!, [shop[5]!, shop[6]!]);
        const response = await signedBeacon(client.post(PERSONAL), {
            page: "home",
            widgets: [{ key: "offer_cards", count: 4 }],
            viewed: viewed([shop[0]!, shop[1]!]),
        });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const widget = widgetOf(response, "offer_cards");
        assert.isTrue(widget.personal);
        const [card] = widget.cards!;
        assert.equal(card!.kind, "keep_shopping");
        assert.deepInclude(card!.category, { id: categoryId, name: "کفش" });
        assert.deepEqual(
            card!.items.map((item) => item.product.id),
            [shop[0], shop[1], shop[5], shop[6]],
        );
        assert.deepEqual(card!.items[0]!.reasons, ["viewed"]);
        assert.deepEqual(card!.items[2]!.reasons, ["related"]);

        const bought = await signedBeacon(client.post(PERSONAL), {
            page: "home",
            widgets: [{ key: "offer_cards", count: 4, keep_shopping: false }],
            viewed: viewed([shop[0]!, shop[1]!]),
        });
        const picks = widgetOf(bought, "offer_cards").cards!;
        assert.equal(picks[0]!.kind, "picks", "the merchant's switch turns keep shopping off");
        assert.lengthOf(picks[0]!.items, 4);
    });

    test("offer cards: a picks card carries the merchant's headline; an excluded category gets no card (§6.10)", async ({
        client,
        assert,
    }) => {
        const shop = await products(10);
        const categoryId = await category(shop, null, "ورزشی");
        await admin()
            .table("rec_category_settings")
            .insert({ tenant_id: TEST_TENANT_ID, category_id: categoryId, headline: JSON.stringify({ fa: "آماده برای ورزش" }) });
        const request = {
            page: "home",
            widgets: [{ key: "offer_cards", count: 4, keep_shopping: false }],
            viewed: viewed([shop[0]!, shop[1]!]),
        };
        const response = await signedBeacon(client.post(PERSONAL), request);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const [card] = widgetOf(response, "offer_cards").cards! as Array<Card & { headline: string | null }>;
        assert.equal(card!.kind, "picks");
        assert.equal(card!.headline, "آماده برای ورزش");

        await admin()
            .table("rec_settings")
            .insert({ tenant_id: TEST_TENANT_ID, excluded_category_ids: [categoryId] });
        const excluded = await signedBeacon(client.post(PERSONAL), request);
        assert.isFalse(widgetOf(excluded, "offer_cards").personal, "the only category is excluded: the shop's own cards stay");
    });

    test("offer cards: a category with 4 qualifying children gets sub-category tiles", async ({ client, assert }) => {
        const all = await products(32);
        const root = await category(all, null, "لوازم");
        const children: number[] = [];
        for (let i = 0; i < 4; i += 1) children.push(await category(all.slice(i * 8, i * 8 + 8), root, `زیر ${i}`));
        const response = await signedBeacon(client.post(PERSONAL), {
            page: "home",
            widgets: [{ key: "offer_cards", count: 2, keep_shopping: false }],
            viewed: viewed([all[24]!, all[25]!]),
        });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const cards = widgetOf(response, "offer_cards").cards!;
        assert.lengthOf(cards, 1, "a child of the picked category never gets its own card");
        assert.equal(cards[0]!.kind, "picks");
        assert.equal(cards[0]!.category!.id, root);
        assert.lengthOf(cards[0]!.items, 0);
        const tiles = cards[0]!.categories.map((tile) => tile.category.id);
        assert.sameMembers(tiles, children);
        assert.equal(tiles[0], children[3], "the child the shopper engaged with leads");
    });

    test("offer cards: the deals card appears only when the page's band is not personal", async ({ client, assert }) => {
        const onSale = await products(6, { sale: true });
        const full = await products(2);
        await category([...onSale, ...full], null, "تخفیف");
        const alone = await signedBeacon(client.post(PERSONAL), {
            page: "home",
            widgets: [{ key: "offer_cards", count: 4 }],
            viewed: viewed(full),
        });
        alone.assertStatus(200);
        alone.assertAgainstApiSpec();
        const cards = widgetOf(alone, "offer_cards").cards!;
        const deals = cards.find((card) => card.kind === "deals");
        assert.exists(deals);
        assert.isNull(deals!.category);
        assert.lengthOf(deals!.items, 4);
        for (const item of deals!.items) assert.include(onSale, item.product.id);
        const pickIds = cards
            .filter((card) => card.kind !== "deals")
            .flatMap((card) => card.items.map((item) => item.product.id));
        for (const item of deals!.items) assert.notInclude(pickIds, item.product.id, "a product shows in one personal section");

        const withBand = await signedBeacon(client.post(PERSONAL), {
            page: "home",
            widgets: [
                { key: "deals_for_you", count: 4 },
                { key: "offer_cards", count: 4 },
            ],
            viewed: viewed(full),
        });
        withBand.assertStatus(200);
        withBand.assertAgainstApiSpec();
        assert.isTrue(widgetOf(withBand, "deals_for_you").personal);
        const offer = widgetOf(withBand, "offer_cards");
        assert.notExists(
            (offer.cards ?? []).find((card) => card.kind === "deals"),
            "at most one personal deals surface per page",
        );
    });

    test("a held-out visitor gets every widget's fallback", async ({ client, assert }) => {
        env.set("RECS_EXPERIMENT_SALT", SALT);
        const [a] = await products(1);
        const near = await products(8);
        await similarList(a!, near);
        const response = await signedBeacon(client.post(PERSONAL), {
            page: "home",
            visitor_id: visitorIn("holdout"),
            widgets: [{ key: "related_viewed", count: 6 }],
            viewed: viewed([a!]),
        });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        assert.deepInclude(response.body().data, { variant: "holdout", eligible: true });
        assert.deepEqual(widgetOf(response, "related_viewed"), {
            key: "related_viewed",
            personal: false,
            source: "fallback",
            items: [],
        } as never);
    });
});
