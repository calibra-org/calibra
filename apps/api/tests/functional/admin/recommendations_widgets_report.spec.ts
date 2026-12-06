import cache from "@adonisjs/cache/services/main";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import Customer from "#models/customer";
import type User from "#models/user";
import { AUDIENCE_TZ } from "#services/audience/rollup";
import { REC_EVENT_KIND, REC_SOURCE, REC_WIDGET } from "#services/recs/codes";
import { rollupRecs } from "#services/recs/report";
import { nextTier } from "#services/recs/report_widgets";
import { REC_VARIANT } from "#services/recs/rollout";
import { makeUser } from "#tests/helpers/members";
import { clearRecsFixtures, createShopProduct, ensureOtherTenant, OTHER_TENANT_ID } from "#tests/helpers/recs";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";
import { truncateAndCleanup } from "#tests/helpers/truncate";

/**
 * Analytics → Recommendations page reads (`docs/recommendations-reference.md`, D20): every widget's
 * numbers with the data-maturity card (`/widgets`) and the most clicked recommended products
 * (`/products`). Descriptive only; cached under `adminRecs`, busted by the rollup.
 */

const WIDGETS = "/api/v1/admin/reports/recommendations/widgets";
const PRODUCTS = "/api/v1/admin/reports/recommendations/products";
const admin = () => db.connection("postgres_admin");
const today = () => DateTime.now().setZone(AUDIENCE_TZ).toISODate()!;
const query = () => ({ date_from: DateTime.now().setZone(AUDIENCE_TZ).minus({ days: 6 }).toISODate()!, date_to: today() });

async function createUser(role: "owner" | "customer"): Promise<User> {
    const user = await makeUser({ email: `${role}-recs-widgets@raayti.dev`, passwordHash: "Passw0rd1!", role, locale: "fa" });
    await Customer.create({ userId: user.id, firstName: "S", lastName: "R", countryDefault: "IR" });
    return user;
}

async function dailyRow(overrides: Record<string, unknown>, tenantId = TEST_TENANT_ID) {
    await admin()
        .table("rec_daily")
        .insert({
            tenant_id: tenantId,
            day: today(),
            widget: REC_WIDGET.similar,
            source: REC_SOURCE.public,
            variant: REC_VARIANT.none,
            ...overrides,
        });
}

async function click(productId: number, kind: "click" | "add" = "click", tenantId = TEST_TENANT_ID) {
    await admin().table("rec_events").insert({
        tenant_id: tenantId,
        occurred_at: new Date(),
        kind: REC_EVENT_KIND[kind],
        widget: REC_WIDGET.similar,
        source: REC_SOURCE.public,
        variant: REC_VARIANT.none,
        product_id: productId,
    });
}

test.group("Admin — Analytics → Recommendations: widgets and top products", (group) => {
    group.each.setup(async () => {
        const cleanup = await truncateAndCleanup();
        await clearRecsFixtures();
        await ensureOtherTenant();
        await cache.clear();
        return cleanup;
    });

    test("unauthenticated → 401, a shopper → 403, a bad window → 422", async ({ client }) => {
        const shopper = await createUser("customer");
        for (const url of [WIDGETS, PRODUCTS]) {
            (await client.get(url).qs(query())).assertStatus(401);
            (await client.get(url).qs(query()).withGuard("api").loginAs(shopper)).assertStatus(403);
        }
        const owner = await createUser("owner");
        (await client.get(WIDGETS).qs({ date_from: "x", date_to: "y" }).withGuard("api").loginAs(owner)).assertStatus(422);
    });

    test("one row per widget, totals across widgets, fallback share and the daily series; no other shop's rows", async ({
        client,
        assert,
    }) => {
        await dailyRow({ impressions: 100, viewable: 80, clicks: 8, adds: 4, orders_direct: 1, orders_assisted: 3 });
        await dailyRow({
            widget: REC_WIDGET.deals_for_you,
            source: REC_SOURCE.personal,
            variant: REC_VARIANT.treatment,
            impressions: 30,
            viewable: 0,
            clicks: 3,
        });
        await dailyRow({
            widget: REC_WIDGET.deals_for_you,
            source: REC_SOURCE.fallback,
            variant: REC_VARIANT.holdout,
            impressions: 10,
            viewable: 0,
            clicks: 0,
        });
        await dailyRow({ impressions: 999, clicks: 999 }, OTHER_TENANT_ID);
        await admin()
            .table("rec_shop_state")
            .insert({
                tenant_id: TEST_TENANT_ID,
                tier: 0,
                ranked_by: "engagement",
                counts: JSON.stringify({
                    views_90d: 400,
                    sellable: 12,
                    orders_90d: 5,
                    best_seller_items: 1,
                    neighbors: { pairs: { co_view: 2, co_cart: 0, co_buy: 1 }, products_with_lists: 9 },
                }),
                last_run_at: new Date(),
            });

        const owner = await createUser("owner");
        const response = await client.get(WIDGETS).qs(query()).withGuard("api").loginAs(owner);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const body = response.body();
        assert.deepInclude(body.totals, { impressions: 140, clicks: 11, adds: 4, orders_direct: 1, orders_assisted: 3 });
        const similar = body.widgets.find((row: { widget: string }) => row.widget === "similar");
        assert.closeTo(similar.ctr, 0.1, 1e-9, "clicks per viewable impression");
        assert.closeTo(similar.add_rate, 0.05, 1e-9);
        assert.equal(similar.fallback_share, 0);
        const deals = body.widgets.find((row: { widget: string }) => row.widget === "deals_for_you");
        assert.closeTo(deals.ctr, 0.075, 1e-9, "per impression when nothing was measured viewable");
        assert.closeTo(deals.fallback_share, 0.25, 1e-9);
        assert.deepEqual(body.daily, [{ day: today(), impressions: 140, clicks: 11, orders_assisted: 3 }]);
        assert.deepInclude(body.maturity, {
            tier: 0,
            ranked_by: "engagement",
            views_90d: 400,
            products_with_lists: 9,
            next_tier: { tier: 1, views_needed: 600, sellable_needed: 18 },
            best_sellers: { orders_needed: 15, items_needed: 3 },
        });
    });

    test("maturity before the first nightly run, and the next-tier rule", async ({ client, assert }) => {
        const owner = await createUser("owner");
        const response = await client.get(WIDGETS).qs(query()).withGuard("api").loginAs(owner);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        assert.isNull(response.body().maturity.tier);
        assert.deepEqual(response.body().widgets, []);
        assert.deepEqual(nextTier(1, 4_000, 100), { tier: 2, views_needed: 6_000, sellable_needed: 0 });
        assert.isNull(nextTier(3, 1, 1));
    });

    test("top products: most clicked first with their adds and names; another shop's clicks never count", async ({
        client,
        assert,
    }) => {
        const a = await createShopProduct(TEST_TENANT_ID, { regularPrice: 100_000, name: "کفش" });
        const b = await createShopProduct(TEST_TENANT_ID, { regularPrice: 100_000, name: "کیف" });
        const foreign = await createShopProduct(OTHER_TENANT_ID, { regularPrice: 100_000 });
        await click(a);
        await click(b);
        await click(b);
        await click(b, "add");
        for (let i = 0; i < 5; i += 1) await click(foreign, "click", OTHER_TENANT_ID);
        const owner = await createUser("owner");
        const response = await client.get(PRODUCTS).qs(query()).withGuard("api").loginAs(owner);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        assert.deepEqual(response.body().data, [
            { product_id: b, name: "کیف", clicks: 2, adds: 1 },
            { product_id: a, name: "کفش", clicks: 1, adds: 0 },
        ]);
    });

    test("cache: cold miss, warm hit, the rollup's bust shows fresh numbers, still on spec", async ({ client, assert }) => {
        const owner = await createUser("owner");
        const cold = await client.get(WIDGETS).qs(query()).withGuard("api").loginAs(owner);
        assert.equal(cold.header("x-raayti-cache"), "miss");
        await dailyRow({ impressions: 5, viewable: 5 });
        const warm = await client.get(WIDGETS).qs(query()).withGuard("api").loginAs(owner);
        assert.equal(warm.header("x-raayti-cache"), "hit");
        assert.equal(warm.body().totals.impressions, 0);
        await rollupRecs(new Date(), TEST_TENANT_ID);
        const fresh = await client.get(WIDGETS).qs(query()).withGuard("api").loginAs(owner);
        assert.equal(fresh.header("x-raayti-cache"), "miss");
        assert.equal(fresh.body().totals.impressions, 5);
        fresh.assertAgainstApiSpec();
    });
});
