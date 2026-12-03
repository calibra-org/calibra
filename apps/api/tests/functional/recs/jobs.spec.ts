import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import RecsStatsJob from "#jobs/recs_stats_job";
import { DISPATCH_SPREAD_MINUTES, dispatchOffsetMinutes } from "#services/recs/jobs";
import { readRolloutPercent, setRolloutPercent, shopInRollout, isPersonalizationActive } from "#services/recs/rollout";
import { dispatchNightlyRecs, pruneAllShops } from "#services/recs/runner";
import { switchToAppRoleConnection } from "#tests/helpers/app_role";
import { resetPhase05 } from "#tests/helpers/orders";
import { clearRecsFixtures, createShopProduct, ensureOtherTenant, inTenant, OTHER_TENANT_ID } from "#tests/helpers/recs";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

const DAY = 86_400_000;

async function insertRecEvent(tenantId: number, daysAgo: number) {
    await db
        .connection("postgres_admin")
        .table("rec_events")
        .insert({
            tenant_id: tenantId,
            occurred_at: new Date(Date.now() - daysAgo * DAY),
            kind: 1,
            widget: 8,
            source: 1,
            variant: 1,
            product_id: 1,
        });
}

async function count(table: string, tenantId: number): Promise<number> {
    const row = await db.connection("postgres_admin").from(table).where("tenant_id", tenantId).count("* as n").first();
    return Number(row?.n ?? 0);
}

test.group("Recs — scheduling (recs-worker, D22)", (group) => {
    group.each.setup(async () => {
        await resetPhase05();
        await clearRecsFixtures();
        await ensureOtherTenant();
    });

    test("the dispatcher enqueues one run per active shop at its offset inside 03:30–06:30", async ({ assert }) => {
        await db.connection("postgres_admin").from("tenants").where("id", OTHER_TENANT_ID).update({ status: "suspended" });
        const enqueued: Array<{ tenantId: bigint; delayMs: number }> = [];
        try {
            await dispatchNightlyRecs(async (tenantId, delayMs) => {
                enqueued.push({ tenantId, delayMs });
            });
        } finally {
            await db.connection("postgres_admin").from("tenants").where("id", OTHER_TENANT_ID).update({ status: "active" });
        }
        const ids = enqueued.map((entry) => Number(entry.tenantId));
        assert.include(ids, TEST_TENANT_ID);
        assert.notInclude(ids, OTHER_TENANT_ID, "a suspended shop is skipped");
        for (const entry of enqueued) {
            assert.equal(entry.delayMs, dispatchOffsetMinutes(entry.tenantId) * 60_000);
            assert.isBelow(entry.delayMs, DISPATCH_SPREAD_MINUTES * 60_000);
        }
    });

    test("recs jobs ride the recs queue only", async ({ assert }) => {
        const { default: RecsDispatchJob } = await import("#jobs/recs_dispatch_job");
        const { default: RecsPruneJob } = await import("#jobs/recs_prune_job");
        assert.equal(RecsStatsJob.options.queue, "recs");
        assert.equal(RecsDispatchJob.options.queue, "recs");
        assert.equal(RecsPruneJob.options.queue, "recs");
    });

    test("the stats job runs a shop end to end (sync queue)", async ({ assert }) => {
        const id = await createShopProduct(TEST_TENANT_ID, { regularPrice: 100_000 });
        await RecsStatsJob.dispatch({ tenantId: String(TEST_TENANT_ID) });
        const row = await db.connection("postgres_admin").from("product_stats").where("product_id", id).first();
        assert.equal(Number(row?.popularity_rank), 1);
        const state = await db.connection("postgres_admin").from("rec_shop_state").where("tenant_id", TEST_TENANT_ID).first();
        assert.equal(state?.ranked_by, "engagement");
        assert.equal(state?.tier, 0);
    });
});

test.group("Recs — retention (§5.5)", (group) => {
    group.each.setup(async () => {
        await resetPhase05();
        await clearRecsFixtures();
        await ensureOtherTenant();
    });

    test("rec_events past 90 days go; price history past 180 days goes except the price at the cutoff", async ({ assert }) => {
        await insertRecEvent(TEST_TENANT_ID, 91);
        await insertRecEvent(TEST_TENANT_ID, 89);
        const id = await createShopProduct(TEST_TENANT_ID, { regularPrice: 1_000_000 });
        const admin = db.connection("postgres_admin");
        const at = (days: number) => DateTime.utc().minus({ days }).toSQL()!;
        await admin.table("product_price_changes").insert([
            {
                tenant_id: TEST_TENANT_ID,
                product_id: id,
                changed_at: at(300),
                regular_price: 900_000,
                effective_price: 900_000,
                cause: 0,
            },
            {
                tenant_id: TEST_TENANT_ID,
                product_id: id,
                changed_at: at(200),
                regular_price: 950_000,
                effective_price: 950_000,
                cause: 1,
            },
            {
                tenant_id: TEST_TENANT_ID,
                product_id: id,
                changed_at: at(100),
                regular_price: 1_000_000,
                effective_price: 1_000_000,
                cause: 1,
            },
        ]);

        const restore = await switchToAppRoleConnection();
        let totals;
        try {
            totals = await pruneAllShops(new Date(), TEST_TENANT_ID);
        } finally {
            await restore();
        }
        assert.equal(totals.recEvents, 1);
        assert.equal(totals.priceChanges, 1);
        assert.equal(await count("rec_events", TEST_TENANT_ID), 1);
        const kept = (await admin.from("product_price_changes").where("product_id", id).orderBy("changed_at")) as Array<{
            regular_price: string;
        }>;
        assert.deepEqual(
            kept.map((row) => Number(row.regular_price)),
            [950_000, 1_000_000, 1_000_000],
            "the 200-day-old row is the price in effect at the cutoff: kept",
        );
    });

    test("a shop's pass never touches another shop's rows", async ({ assert }) => {
        await insertRecEvent(TEST_TENANT_ID, 120);
        await insertRecEvent(OTHER_TENANT_ID, 120);
        const restore = await switchToAppRoleConnection();
        try {
            await pruneAllShops(new Date(), TEST_TENANT_ID);
        } finally {
            await restore();
        }
        assert.equal(await count("rec_events", TEST_TENANT_ID), 0);
        assert.equal(await count("rec_events", OTHER_TENANT_ID), 1);
    });
});

test.group("Recs — personalization switch and rollout (D-Q3)", (group) => {
    group.each.setup(async () => {
        await clearRecsFixtures();
        await ensureOtherTenant();
    });

    test("default 20% stage; the switch and the cohort both gate personal mode", async ({ assert }) => {
        assert.equal(await readRolloutPercent(), 20);
        await setRolloutPercent(100);
        assert.isTrue(await inTenant(TEST_TENANT_ID, () => isPersonalizationActive()), "default on, every shop at 100%");
        await setRolloutPercent(0);
        assert.isFalse(await inTenant(TEST_TENANT_ID, () => isPersonalizationActive()));
        await setRolloutPercent(20);
        assert.equal(await inTenant(TEST_TENANT_ID, () => isPersonalizationActive()), shopInRollout(TEST_TENANT_ID, 20));
        await assert.rejects(() => setRolloutPercent(101));
    });
});
