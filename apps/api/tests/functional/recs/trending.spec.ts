import cache from "@adonisjs/cache/services/main";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import { refreshTrendingShops, runShopStats } from "#services/recs/runner";
import { refreshShopTrend } from "#services/recs/trending";
import { switchToAppRoleConnection } from "#tests/helpers/app_role";
import {
    clearRecsFixtures,
    createShopProduct,
    ensureOtherTenant,
    inTenant,
    OTHER_TENANT_ID,
    seedProductViews,
    seedVisit,
} from "#tests/helpers/recs";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";
import { truncateAndCleanup } from "#tests/helpers/truncate";

/**
 * "Trending this week" (W16, `docs/recommendations-reference.md`, P2.2): the nightly trend score with its
 * distinct-visitor gate, the hourly refresh for T2+ shops, and the rails-only `sort=trending`.
 */

const admin = () => db.connection("postgres_admin");
const HOUR = 3_600_000;

async function trendOf(productId: number, tenantId = TEST_TENANT_ID): Promise<number> {
    const row = await admin().from("product_stats").where({ tenant_id: tenantId, product_id: productId }).first();
    return Number(row?.trend ?? 0);
}

test.group("Recs — trending this week (W16)", (group) => {
    group.each.setup(async () => {
        const cleanup = await truncateAndCleanup();
        await clearRecsFixtures();
        await ensureOtherTenant();
        await cache.clear();
        return cleanup;
    });

    test("the nightly run scores trend only for items 3+ distinct visitors viewed in the short window", async ({ assert }) => {
        const rising = await createShopProduct(TEST_TENANT_ID, { regularPrice: 1_000_000 });
        const lonely = await createShopProduct(TEST_TENANT_ID, { regularPrice: 1_000_000 });
        const steady = await createShopProduct(TEST_TENANT_ID, { regularPrice: 1_000_000 });
        const now = new Date();
        await seedProductViews(rising, 4, { at: new Date(now.getTime() - 2 * HOUR) });
        /** One shopper viewing an item eight times is not a trend. */
        for (let i = 0; i < 8; i += 1) await seedVisit("one-shopper", [lonely], { at: new Date(now.getTime() - (i + 1) * HOUR) });
        /** Steady: 3 views a week for four weeks — the same pace now as before. */
        for (let week = 0; week < 4; week += 1) {
            await seedProductViews(steady, 3, { at: new Date(now.getTime() - (week * 7 + 1) * 24 * HOUR) });
        }
        await runShopStats(TEST_TENANT_ID, now);
        assert.isAbove(await trendOf(rising), 0);
        assert.equal(await trendOf(lonely), 0, "one visitor's views never make an item trending");
        assert.isAbove(await trendOf(rising), await trendOf(steady), "rising beats a steady pace");
        const state = await admin().from("rec_shop_state").where("tenant_id", TEST_TENANT_ID).first();
        assert.isAtLeast(
            Number(state.counts.trending_items),
            1,
            "the shop's count of trending items is kept for the maturity card",
        );
    });

    test("sort=trending lists only trending items, the fastest first; a refresh busts the cached rail", async ({
        client,
        assert,
    }) => {
        const a = await createShopProduct(TEST_TENANT_ID, { regularPrice: 1_000_000 });
        const b = await createShopProduct(TEST_TENANT_ID, { regularPrice: 1_000_000 });
        await createShopProduct(TEST_TENANT_ID, { regularPrice: 1_000_000 });
        const now = new Date();
        await seedProductViews(a, 3, { at: new Date(now.getTime() - HOUR) });
        await seedProductViews(b, 6, { at: new Date(now.getTime() - HOUR) });
        await runShopStats(TEST_TENANT_ID, now);

        const first = await client.get("/api/v1/products").qs({ sort: "trending", limit: 12 });
        first.assertStatus(200);
        first.assertAgainstApiSpec();
        assert.deepEqual(
            first.body().data.map((p: { id: number }) => p.id),
            [b, a],
        );

        await seedProductViews(a, 10, { at: new Date(now.getTime() - HOUR / 2) });
        const warm = await client.get("/api/v1/products").qs({ sort: "trending", limit: 12 });
        assert.deepEqual(
            warm.body().data.map((p: { id: number }) => p.id),
            [b, a],
            "the cached rail stands until the score moves",
        );

        await admin().from("rec_shop_state").where("tenant_id", TEST_TENANT_ID).update({ tier: 2 });
        const refreshed = await inTenant(TEST_TENANT_ID, () => refreshShopTrend(new Date()));
        assert.isTrue(refreshed.changed);
        const fresh = await client.get("/api/v1/products").qs({ sort: "trending", limit: 12 });
        fresh.assertStatus(200);
        fresh.assertAgainstApiSpec();
        assert.deepEqual(
            fresh.body().data.map((p: { id: number }) => p.id),
            [a, b],
        );
    });

    test("the hourly refresh touches only T2+ shops with activity in the last hour, under raayti_app", async ({ assert }) => {
        const mine = await createShopProduct(TEST_TENANT_ID, { regularPrice: 1_000_000 });
        const theirs = await createShopProduct(OTHER_TENANT_ID, { regularPrice: 1_000_000 });
        await runShopStats(TEST_TENANT_ID);
        await runShopStats(OTHER_TENANT_ID);
        await seedProductViews(mine, 3, { at: new Date(Date.now() - HOUR / 4) });
        await seedProductViews(theirs, 3, { tenantId: OTHER_TENANT_ID, at: new Date(Date.now() - HOUR / 4) });
        await admin().from("rec_shop_state").where("tenant_id", TEST_TENANT_ID).update({ tier: 2 });
        const restore = await switchToAppRoleConnection();
        try {
            assert.isAtLeast(await refreshTrendingShops(), 1);
        } finally {
            await restore();
        }
        assert.isAbove(await trendOf(mine), 0, "the T2 shop is refreshed");
        assert.equal(await trendOf(theirs, OTHER_TENANT_ID), 0, "a T0 shop keeps its nightly score");
    });
});
