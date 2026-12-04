import cache from "@adonisjs/cache/services/main";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { assignVisitorArm, setRolloutPercent } from "#services/recs/rollout";
import SettingsService from "#services/settings_service";
import env from "#start/env";
import { RECS_PERSONAL_PER_VISITOR } from "#start/limiter";
import { appRoleBearer, switchToAppRoleConnection } from "#tests/helpers/app_role";
import { signedBeacon } from "#tests/helpers/audience";
import { createDeal } from "#tests/helpers/deals";
import { clearRecsFixtures, createShopProduct, ensureOtherTenant, inTenant, OTHER_TENANT_ID } from "#tests/helpers/recs";
import { createShopper } from "#tests/helpers/shopper";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";
import { truncateAndCleanup } from "#tests/helpers/truncate";

const PERSONAL = "/api/v1/storefront/recs/personal";
const SALT = "recs-test-salt-0123456789abcdef";
const admin = () => db.connection("postgres_admin");

/** A category of `tenantId` with the given products linked to it (directly, as a listing sees them). */
async function category(productIds: number[], tenantId = TEST_TENANT_ID): Promise<number> {
    const [row] = (await admin().table("product_categories").insert({ tenant_id: tenantId }).returning("id")) as Array<{
        id: number;
    }>;
    const id = Number(row!.id);
    await admin()
        .table("product_category_links")
        .insert(productIds.map((productId) => ({ tenant_id: tenantId, product_id: productId, category_id: id })));
    return id;
}

/** `count` products on sale (an honest 20% off), plus `plain` full-price ones, all in one category. */
async function saleCategory(count: number, plain = 0, tenantId = TEST_TENANT_ID) {
    const onSale: number[] = [];
    for (let i = 0; i < count; i += 1)
        onSale.push(await createShopProduct(tenantId, { regularPrice: 1_000_000, salePrice: 800_000 }));
    const full: number[] = [];
    for (let i = 0; i < plain; i += 1) full.push(await createShopProduct(tenantId, { regularPrice: 1_000_000 }));
    const categoryId = await category([...onSale, ...full], tenantId);
    return { onSale, full, categoryId };
}

function body(overrides: Record<string, unknown> = {}) {
    return { page: "home", widgets: [{ key: "deals_for_you", count: 8 }], ...overrides };
}

const viewed = (ids: number[], at = new Date()) => ids.map((id) => ({ id, at: at.toISOString() }));

/** A visitor id that lands in the wanted arm under {@link SALT}. */
function visitorIn(variant: "treatment" | "holdout"): string {
    for (let i = 0; i < 10_000; i += 1) {
        const id = `recsVisitor${String(i).padStart(11, "0")}`;
        if (assignVisitorArm({ visitorId: id, salt: SALT }).variant === variant) return id;
    }
    throw new Error("no visitor found");
}

async function clearCategories() {
    await admin().from("product_categories").whereIn("tenant_id", [TEST_TENANT_ID, OTHER_TENANT_ID]).delete();
}

test.group("Recs — POST /storefront/recs/personal (Deals for you, D8/D12)", (group) => {
    group.each.setup(async () => {
        const cleanup = await truncateAndCleanup();
        await clearRecsFixtures();
        await clearCategories();
        await ensureOtherTenant();
        await new SettingsService().clearCache();
        await cache.clear();
        await setRolloutPercent(100);
        env.set("RECS_EXPERIMENT_SALT", "");
        return async () => {
            env.set("RECS_EXPERIMENT_SALT", "");
            await clearCategories();
            await cleanup();
        };
    });

    test("an unsigned call is a 401; a malformed body a 422", async ({ client }) => {
        (await client.post(PERSONAL).json(body())).assertStatus(401);
        (
            await signedBeacon(client.post(PERSONAL), { page: "home", widgets: [{ key: "deals_for_you", count: 99 }] })
        ).assertStatus(422);
    });

    test("outside the rollout nothing is scored and every widget keeps its fallback", async ({ client, assert }) => {
        await setRolloutPercent(0);
        const { onSale } = await saleCategory(8);
        const response = await signedBeacon(client.post(PERSONAL), body({ viewed: viewed(onSale.slice(0, 3)) }));
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const data = response.body().data;
        assert.isFalse(data.active);
        assert.isNull(data.variant);
        assert.deepEqual(data.widgets, [{ key: "deals_for_you", personal: false, source: "fallback", items: [] }]);
        assert.equal(response.header("cache-control"), "private, no-store");
    });

    test("the owner's switch off wins over the rollout", async ({ client, assert }) => {
        await inTenant(TEST_TENANT_ID, () => new SettingsService().set("recommendations", "personalization", false, "boolean"));
        await new SettingsService().clearCache();
        const { onSale } = await saleCategory(8);
        const response = await signedBeacon(client.post(PERSONAL), body({ viewed: viewed(onSale.slice(0, 3)) }));
        response.assertStatus(200);
        assert.isFalse(response.body().data.active);
    });

    test("a visitor over the per-minute budget gets a 429; another visitor is unaffected", async ({ client, assert }) => {
        const visitor = "recsLimitVisitor0000000";
        for (let i = 0; i < RECS_PERSONAL_PER_VISITOR; i += 1) {
            (await signedBeacon(client.post(PERSONAL), body({ visitor_id: visitor }))).assertStatus(200);
        }
        const over = await signedBeacon(client.post(PERSONAL), body({ visitor_id: visitor }));
        over.assertStatus(429);
        const other = await signedBeacon(client.post(PERSONAL), body({ visitor_id: "recsLimitVisitor1111111" }));
        other.assertStatus(200);
        assert.isTrue(other.body().data.active);
    });

    test("a single curiosity view never unlocks the personal band (visitor gate, §4.1)", async ({ client, assert }) => {
        const { onSale } = await saleCategory(8);
        const one = await signedBeacon(client.post(PERSONAL), body({ viewed: viewed(onSale.slice(0, 1)) }));
        one.assertStatus(200);
        assert.isFalse(one.body().data.eligible);
        assert.isFalse(one.body().data.widgets[0].personal);
        const old = await signedBeacon(
            client.post(PERSONAL),
            body({ viewed: viewed(onSale.slice(0, 3), new Date(Date.now() - 40 * 86_400_000)) }),
        );
        assert.isFalse(old.body().data.eligible, "views older than 30 days are no evidence");
        const two = await signedBeacon(client.post(PERSONAL), body({ viewed: viewed(onSale.slice(0, 3)) }));
        assert.isTrue(two.body().data.eligible);
    });

    test("a guest with no seeds is live but not eligible", async ({ client, assert }) => {
        await saleCategory(8);
        const response = await signedBeacon(client.post(PERSONAL), body());
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const data = response.body().data;
        assert.isTrue(data.active);
        assert.equal(data.variant, "treatment");
        assert.isFalse(data.eligible);
        assert.isFalse(data.widgets[0].personal);
    });

    test("views in a category re-rank the band's honest deals around it, as many as the band shows", async ({
        client,
        assert,
    }) => {
        const shoes = await saleCategory(6, 2);
        const other = await saleCategory(6, 2);
        const response = await signedBeacon(client.post(PERSONAL), body({ viewed: viewed([shoes.full[0]!, shoes.full[1]!]) }));
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const data = response.body().data;
        assert.isTrue(data.eligible);
        const widget = data.widgets[0];
        assert.isTrue(widget.personal);
        assert.equal(widget.source, "personal");
        assert.lengthOf(widget.items, 8);
        const firstFour = widget.items.slice(0, 4).map((entry: { product: { id: number } }) => entry.product.id);
        for (const id of firstFour) assert.include(shoes.onSale, id, "the category the shopper browsed comes first");
        assert.deepEqual(widget.items[0].reasons, ["in_category"]);
        assert.equal(widget.items[0].category_id, shoes.categoryId);
        assert.include(other.onSale, widget.items.at(-1).product.id);
        assert.deepEqual(widget.items.at(-1).reasons, ["on_sale"]);
        assert.equal(widget.items[0].product.effective_price, 800_000, "the public price, never a personal one");
    });

    test("an item that got cheaper since the shopper's view leads with the price-drop reason", async ({ client, assert }) => {
        const { onSale, full } = await saleCategory(6, 2);
        const viewedAt = new Date();
        await new Promise((resolve) => setTimeout(resolve, 20));
        await admin().from("products").where("id", full[0]!).update({ sale_price: 700_000 });
        await cache.clear();
        const response = await signedBeacon(
            client.post(PERSONAL),
            body({ viewed: [{ id: full[0]!, at: viewedAt.toISOString() }, ...viewed(onSale.slice(0, 1), viewedAt)] }),
        );
        response.assertStatus(200);
        const widget = response.body().data.widgets[0];
        assert.isTrue(widget.personal);
        assert.equal(widget.items[0].product.id, full[0]);
        assert.deepEqual(widget.items[0].reasons, ["viewed", "price_drop"]);
    });

    test("cart items and the device's purchases never appear", async ({ client, assert }) => {
        const { onSale, full } = await saleCategory(8, 2);
        const response = await signedBeacon(
            client.post(PERSONAL),
            body({ viewed: viewed(full), cart: [onSale[0]], purchased: [onSale[1]] }),
        );
        response.assertStatus(200);
        const ids = response.body().data.widgets[0].items.map((entry: { product: { id: number } }) => entry.product.id);
        assert.notInclude(ids, onSale[0]);
        assert.notInclude(ids, onSale[1]);
        assert.lengthOf(ids, 6);
    });

    test("another shop's products are no seeds here", async ({ client, assert }) => {
        await saleCategory(8);
        const foreign = await saleCategory(6, 2, OTHER_TENANT_ID);
        const response = await signedBeacon(client.post(PERSONAL), body({ viewed: viewed(foreign.full) }));
        response.assertStatus(200);
        assert.isFalse(response.body().data.eligible);
    });

    test("a held-out visitor is eligible but gets the fallback; a treated one the personal order", async ({ client, assert }) => {
        env.set("RECS_EXPERIMENT_SALT", SALT);
        const { full } = await saleCategory(6, 2);
        const holdout = await signedBeacon(
            client.post(PERSONAL),
            body({ visitor_id: visitorIn("holdout"), viewed: viewed(full) }),
        );
        holdout.assertStatus(200);
        holdout.assertAgainstApiSpec();
        assert.deepInclude(holdout.body().data, { variant: "holdout", analyzed: true, eligible: true });
        assert.isFalse(holdout.body().data.widgets[0].personal);

        const treated = await signedBeacon(
            client.post(PERSONAL),
            body({ visitor_id: visitorIn("treatment"), viewed: viewed(full) }),
        );
        assert.deepInclude(treated.body().data, { variant: "treatment", analyzed: true, eligible: true });
        assert.isTrue(treated.body().data.widgets[0].personal);

        const gpc = await signedBeacon(
            client.post(PERSONAL),
            body({ visitor_id: visitorIn("holdout"), no_tracking: true, viewed: viewed(full) }),
        );
        assert.deepInclude(gpc.body().data, { variant: "treatment", analyzed: false });
    });

    test("a curated deal's price reaches the card", async ({ client, assert }) => {
        const products: number[] = [];
        for (let i = 0; i < 6; i += 1) products.push(await createShopProduct(TEST_TENANT_ID, { regularPrice: 1_000_000 }));
        const seeds = [
            await createShopProduct(TEST_TENANT_ID, { regularPrice: 1_000_000 }),
            await createShopProduct(TEST_TENANT_ID, { regularPrice: 1_000_000 }),
        ];
        await category([...products, ...seeds]);
        await inTenant(TEST_TENANT_ID, async () => {
            for (const id of products) {
                await createDeal({ id }, { dealPrice: 600_000, startsAt: DateTime.utc().minus({ minutes: 5 }) });
            }
        });
        await cache.clear();
        const response = await signedBeacon(client.post(PERSONAL), body({ viewed: viewed(seeds) }));
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const widget = response.body().data.widgets[0];
        assert.isTrue(widget.personal);
        assert.equal(widget.items[0].product.effective_price, 600_000);
        assert.isNotNull(widget.items[0].product.deal);
    });

    test("a member's history comes from the account (under the app role and RLS)", async ({ client, assert }) => {
        const { full } = await saleCategory(6, 2);
        const shopper = await createShopper();
        await admin()
            .table("recently_viewed_products")
            .insert(
                full.map((productId) => ({
                    tenant_id: TEST_TENANT_ID,
                    customer_id: shopper.customer.id,
                    product_id: productId,
                    viewed_at: new Date(),
                })),
            );
        const bearer = await appRoleBearer(shopper.user);
        const restore = await switchToAppRoleConnection();
        try {
            const response = await signedBeacon(client.post(PERSONAL).header("authorization", `Bearer ${bearer}`), body());
            response.assertStatus(200);
            response.assertAgainstApiSpec();
            assert.isTrue(response.body().data.eligible);
            assert.isTrue(response.body().data.widgets[0].personal);
        } finally {
            await restore();
        }
    });
});
