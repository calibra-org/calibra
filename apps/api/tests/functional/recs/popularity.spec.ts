import cache from "@adonisjs/cache/services/main";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import { BEST_SELLERS_MIN_ORDERS } from "#services/recs/popularity";
import { runShopStats } from "#services/recs/runner";
import { switchToAppRoleConnection } from "#tests/helpers/app_role";
import { resetPhase05 } from "#tests/helpers/orders";
import {
    clearRecsFixtures,
    createShopProduct,
    ensureOtherTenant,
    OTHER_TENANT_ID,
    seedOrder,
    seedProductViews,
} from "#tests/helpers/recs";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

const DAY = 86_400_000;

async function stats(tenantId: number) {
    const rows = (await db
        .connection("postgres_admin")
        .from("product_stats")
        .where("tenant_id", tenantId)
        .orderBy("popularity_rank", "asc")
        .select("product_id", "popularity_rank", "buyers_90d", "sold", "pop", "units_30d")) as Array<
        Record<string, string | number>
    >;
    return rows.map((row) => ({
        id: Number(row.product_id),
        rank: Number(row.popularity_rank),
        buyers: Number(row.buyers_90d),
        sold: Number(row.sold),
        pop: Number(row.pop),
        units: Number(row.units_30d),
    }));
}

/** Runs the nightly stats on the production posture (raayti_app, RLS), like the recs-worker does. */
async function runAsWorker(tenantId: number) {
    const restore = await switchToAppRoleConnection();
    try {
        return await runShopStats(tenantId);
    } finally {
        await restore();
    }
}

/** Enough qualifying filler orders (on an unlisted product) to clear the 20-order bar. */
async function clearOrderBar(tenantId: number = TEST_TENANT_ID) {
    const filler = await createShopProduct(tenantId, { regularPrice: 10_000 });
    await db.connection("postgres_admin").from("products").where("id", filler).update({ status: "draft" });
    for (let i = 0; i < BEST_SELLERS_MIN_ORDERS; i += 1) {
        await seedOrder({ tenantId, lines: [{ productId: filler }], phone: `0935000${String(1000 + i)}` });
    }
    return filler;
}

test.group("Recs — honest best sellers (D11)", (group) => {
    group.each.setup(async () => {
        await resetPhase05();
        await clearRecsFixtures();
        await ensureOtherTenant();
        await cache.clear();
    });

    test("units sold per distinct buyer from real orders; staff, cancelled and deleted orders never count", async ({
        assert,
    }) => {
        const [a, b, c, d, e] = [
            await createShopProduct(TEST_TENANT_ID, { regularPrice: 100_000 }),
            await createShopProduct(TEST_TENANT_ID, { regularPrice: 100_000 }),
            await createShopProduct(TEST_TENANT_ID, { regularPrice: 100_000 }),
            await createShopProduct(TEST_TENANT_ID, { regularPrice: 100_000 }),
            await createShopProduct(TEST_TENANT_ID, { regularPrice: 100_000 }),
        ];
        await clearOrderBar();
        /** a: three real buyers, one unit each. */
        for (const phone of ["09121110001", "09121110002", "09121110003"]) await seedOrder({ lines: [{ productId: a }], phone });
        /** b: two buyers; one bought 10 units, capped at 3 per order. */
        await seedOrder({ lines: [{ productId: b, quantity: 10 }], phone: "09121110004" });
        await seedOrder({ lines: [{ productId: b }], phone: "+98 912 111 0005" });
        /** c: one buyer, many orders: never a best seller. */
        for (let i = 0; i < 5; i += 1) await seedOrder({ lines: [{ productId: c, quantity: 3 }], phone: "09121110006" });
        /** d: the owner's test orders, a cancelled, a draft and a deleted order. */
        for (let i = 0; i < 4; i += 1)
            await seedOrder({ lines: [{ productId: d, quantity: 3 }], phone: `0912222000${i}`, staff: true });
        await seedOrder({ lines: [{ productId: d }], phone: "09122220010", status: "cancelled" });
        await seedOrder({ lines: [{ productId: d }], phone: "09122220011", status: "draft" });
        await seedOrder({ lines: [{ productId: d }], phone: "09122220012", deleted: true });
        /** e: two buyers, but 120 days ago. */
        for (const phone of ["09121110007", "09121110008"]) {
            await seedOrder({ lines: [{ productId: e }], phone, createdAt: new Date(Date.now() - 120 * DAY) });
        }
        /** b and a 4th best seller so the shop clears the item bar. */
        const f = await createShopProduct(TEST_TENANT_ID, { regularPrice: 100_000 });
        const g = await createShopProduct(TEST_TENANT_ID, { regularPrice: 100_000 });
        for (const phone of ["09121110009", "09121110010"]) {
            await seedOrder({ lines: [{ productId: f }, { productId: g }], phone, createdAt: new Date(Date.now() - 40 * DAY) });
        }

        const result = await runAsWorker(TEST_TENANT_ID);
        assert.equal(result.rankedBy, "sales");

        const rows = await stats(TEST_TENANT_ID);
        const byId = new Map(rows.map((row) => [row.id, row]));
        assert.equal(byId.get(a)!.buyers, 3);
        assert.equal(byId.get(b)!.buyers, 2);
        assert.equal(byId.get(b)!.units, 11);
        assert.equal(byId.get(c)!.buyers, 1);
        assert.equal(byId.get(d)!.buyers, 0, "staff, cancelled, draft and deleted orders never count");
        assert.equal(byId.get(e)!.buyers, 0, "older than 90 days");

        const order = rows.map((row) => row.id);
        /** b: min(10,3) + 1 = 4 decayed units beats a's 3; then f / g (2 each, 40 days old); c ranks by engagement only. */
        assert.isBelow(order.indexOf(b), order.indexOf(a));
        assert.isBelow(order.indexOf(a), order.indexOf(f));
        assert.isBelow(order.indexOf(f), order.indexOf(c));
        assert.isBelow(order.indexOf(f), order.indexOf(d));
    });

    test("below the bar the rank is engagement: views decide, and the listing says so", async ({ client, assert }) => {
        const bought = await createShopProduct(TEST_TENANT_ID, { regularPrice: 100_000 });
        const viewed = await createShopProduct(TEST_TENANT_ID, { regularPrice: 100_000 });
        const busiest = await createShopProduct(TEST_TENANT_ID, { regularPrice: 100_000 });
        await seedProductViews(viewed, 3);
        await seedProductViews(busiest, 6);
        /** A synthetic (dev backfill) session never counts. */
        await seedProductViews(bought, 50, { synthetic: true });
        /** One real order with two buyers is not enough to be "best sellers". */
        await seedOrder({ lines: [{ productId: bought }], phone: "09121110011" });
        await seedOrder({ lines: [{ productId: bought }], phone: "09121110012" });

        const result = await runAsWorker(TEST_TENANT_ID);
        assert.equal(result.rankedBy, "engagement");
        assert.isTrue(result.ranksChanged);

        const restore = await switchToAppRoleConnection();
        try {
            const response = await client.get("/api/v1/products").qs({ sort: "popularity", limit: 2 });
            response.assertStatus(200);
            response.assertAgainstApiSpec();
            const body = response.body();
            assert.equal(body.meta.ranked_by, "engagement");
            assert.deepEqual(
                body.data.map((product: { id: number }) => product.id),
                [bought, busiest],
                "two purchases (weight 5 each) outweigh six views; the 50 synthetic views count for nothing",
            );
            const page2 = await client.get("/api/v1/products").qs({ sort: "popularity", limit: 2, page: 2 });
            assert.deepEqual(
                page2.body().data.map((product: { id: number }) => product.id),
                [viewed],
            );
            const plain = await client.get("/api/v1/products").qs({ sort: "newest" });
            assert.notProperty(plain.body().meta, "ranked_by");
        } finally {
            await restore();
        }
    });

    test("a product the night has not ranked yet sorts after the ranked ones", async ({ client, assert }) => {
        const ranked = await createShopProduct(TEST_TENANT_ID, { regularPrice: 100_000 });
        await seedProductViews(ranked, 1);
        await runAsWorker(TEST_TENANT_ID);
        const fresh = await createShopProduct(TEST_TENANT_ID, { regularPrice: 100_000 });
        const response = await client.get("/api/v1/products").qs({ sort: "popularity" });
        response.assertStatus(200);
        const ids = response.body().data.map((product: { id: number }) => product.id);
        assert.isBelow(ids.indexOf(ranked), ids.indexOf(fresh));
    });

    test("two shops: one shop's orders and views never move the other's ranks", async ({ assert }) => {
        const mine = await createShopProduct(TEST_TENANT_ID, { regularPrice: 100_000 });
        const mineToo = await createShopProduct(TEST_TENANT_ID, { regularPrice: 100_000 });
        const theirs = await createShopProduct(OTHER_TENANT_ID, { regularPrice: 100_000 });
        await seedProductViews(mineToo, 2);
        await seedProductViews(theirs, 30, { tenantId: OTHER_TENANT_ID });
        await clearOrderBar(OTHER_TENANT_ID);

        await runAsWorker(TEST_TENANT_ID);
        const rows = await stats(TEST_TENANT_ID);
        assert.deepEqual(
            rows.map((row) => row.id),
            [mineToo, mine],
        );
        assert.lengthOf(await stats(OTHER_TENANT_ID), 0, "the run wrote nothing for the other shop");

        await runAsWorker(OTHER_TENANT_ID);
        const theirRows = await stats(OTHER_TENANT_ID);
        assert.include(
            theirRows.map((row) => row.id),
            theirs,
        );
        assert.notInclude(
            theirRows.map((row) => row.id),
            mine,
        );
        assert.lengthOf(await stats(TEST_TENANT_ID), 2, "the other shop's run left this shop's rows alone");
        const state = await db
            .connection("postgres_admin")
            .from("rec_shop_state")
            .whereIn("tenant_id", [TEST_TENANT_ID, OTHER_TENANT_ID]);
        assert.lengthOf(state, 2);
    });
});
