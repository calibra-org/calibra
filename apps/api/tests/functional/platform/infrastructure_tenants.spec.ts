import { test } from "@japa/runner";

import { clearMemo } from "#services/infrastructure/memo";
import { readTenantUsage, writeUsageSnapshot } from "#services/infrastructure/tenant_usage";
import { band, levelFor, seriesBands, setThresholdOverrides } from "#services/infrastructure/thresholds";
import {
    TRAFFIC_TENANT_CAP,
    TRAFFIC_WINDOW_MS,
    TenantRequestStats,
    tenantRequestStats,
} from "#services/platform/tenant_request_stats";
import { admin, operatorToken, provisionShop, resetPlatformFixtures, uid } from "#tests/helpers/platform";

const FLEET = "/api/v1/platform/infrastructure/tenants";

/** Start of the window `minutesAgo` minutes back, so flushed rows land inside every range. */
function windowStart(minutesAgo: number): number {
    return Math.floor((Date.now() - minutesAgo * 60_000) / TRAFFIC_WINDOW_MS) * TRAFFIC_WINDOW_MS;
}

/** Record `ok` + `failed` requests for one shop inside the window `minutesAgo` back, then close it. */
async function trafficFor(stats: TenantRequestStats, tenantId: number, ok: number, failed: number, minutesAgo = 10) {
    const at = new Date(windowStart(minutesAgo) + 1000);
    for (let i = 0; i < ok; i++) stats.record(tenantId, 200, "/api/v1/products", at, 40);
    for (let i = 0; i < failed; i++) stats.record(tenantId, 503, "/api/v1/products", at, 1500);
    await stats.flushTraffic(at.getTime() + TRAFFIC_WINDOW_MS);
}

test.group("Platform infrastructure: shops by resource usage", (group) => {
    group.each.setup(async () => {
        await resetPlatformFixtures();
        await admin().rawQuery("TRUNCATE tenant_usage_samples");
        tenantRequestStats.reset();
        clearMemo();
        return () => {
            setThresholdOverrides(null);
            clearMemo();
        };
    });

    test("both endpoints require a platform token", async ({ client }) => {
        (await client.get(FLEET)).assertStatus(401);
        (await client.get("/api/v1/platform/tenants/1/usage")).assertStatus(401);
    });

    test("the fleet table attributes traffic, storage and counts to each shop", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const busy = await provisionShop(client, pat, uid());
        const quiet = await provisionShop(client, pat, uid());
        const stats = new TenantRequestStats();
        await trafficFor(stats, busy.id, 50, 0, 70);
        await trafficFor(stats, busy.id, 90, 10);
        await writeUsageSnapshot(await readTenantUsage());

        const res = await client.get(`${FLEET}?range=24h`).header("Authorization", `Bearer ${pat}`);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const data = res.body().data;
        const row = data.items.find((i: { tenant_id: number }) => i.tenant_id === busy.id);
        assert.equal(row.requests, 150);
        assert.equal(row.errors, 10);
        assert.closeTo(row.error_rate, 10 / 150, 1e-9);
        assert.equal(row.slow, 10);
        assert.equal(row.level, "warning");
        assert.equal(
            row.spark.reduce((s: number, v: number) => s + v, 0),
            150,
        );
        assert.isAbove(row.db_bytes, 0, "a provisioned shop owns settings / tax / shipping rows");
        assert.isNotNull(data.usage_sampled_at);
        assert.isAbove(data.method.db_tables.length, 0);
        assert.deepInclude(data.thresholds, { key: "tenant.error_rate", direction: "above", ...band("errorRate") });

        const idle = data.items.find((i: { tenant_id: number }) => i.tenant_id === quiet.id);
        assert.equal(idle.requests, 0);
        assert.isNull(idle.error_rate);
        assert.equal(idle.level, "unknown");
        assert.lengthOf(idle.spark, row.spark.length);

        const hour = await client.get(`${FLEET}?range=1h`).header("Authorization", `Bearer ${pat}`);
        hour.assertStatus(200);
        hour.assertAgainstApiSpec();
        const recent = hour.body().data.items.find((i: { tenant_id: number }) => i.tenant_id === busy.id);
        assert.equal(recent.requests, 100, "the 70-minute-old window is outside 1h");
    });

    test("replicas flushing the same window sum, and the overflow folds into tenant 0", async ({ assert }) => {
        const a = new TenantRequestStats();
        const b = new TenantRequestStats();
        await trafficFor(a, 9_000_001, 3, 0);
        await trafficFor(b, 9_000_001, 4, 1);
        const rows = (
            await admin().rawQuery(
                `SELECT sum(requests)::int AS requests, sum(errors)::int AS errors, count(*)::int AS n
                 FROM tenant_usage_samples WHERE tenant_id = 9000001`,
            )
        ).rows[0];
        assert.deepEqual(rows, { requests: 8, errors: 1, n: 2 });

        await admin().rawQuery("TRUNCATE tenant_usage_samples");
        const many = new TenantRequestStats();
        const at = new Date(windowStart(10) + 1000);
        for (let id = 1; id <= TRAFFIC_TENANT_CAP + 5; id++) many.record(8_000_000 + id, 200, "/x", at, 10);
        const written = await many.flushTraffic(at.getTime() + TRAFFIC_WINDOW_MS);
        assert.equal(written, TRAFFIC_TENANT_CAP + 1);
        const other = (await admin().rawQuery(`SELECT requests FROM tenant_usage_samples WHERE tenant_id = 0`)).rows[0];
        assert.equal(other.requests, 5);
    });

    test("an open window is not flushed until it closes (or on shutdown)", async ({ assert }) => {
        const stats = new TenantRequestStats();
        const now = Date.now();
        stats.record(9_000_002, 200, "/x", new Date(now), 5);
        assert.equal(await stats.flushTraffic(now), 0);
        assert.equal(await stats.flushTraffic(now, true), 1);
    });

    test("a shop's usage tab returns its series, bands and share of the fleet", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const shop = await provisionShop(client, pat, uid());
        const stats = new TenantRequestStats();
        await trafficFor(stats, shop.id, 40, 0, 20);
        await trafficFor(stats, shop.id, 30, 30, 10);
        await writeUsageSnapshot(await readTenantUsage());

        const res = await client
            .get(`/api/v1/platform/tenants/${shop.id}/usage?range=1h`)
            .header("Authorization", `Bearer ${pat}`);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const data = res.body().data;
        const series = (key: string) => data.series.find((s: { key: string }) => s.key === key);
        assert.lengthOf(series("tenant.requests").points, 2);
        assert.deepEqual(
            series("tenant.error_rate").points.map((p: { v: number }) => p.v),
            [0, 0.5],
        );
        assert.lengthOf(series("tenant.db_bytes").points, 1);
        assert.equal(data.current.tenant_id, shop.id);
        assert.equal(data.current.level, "critical");
        assert.isAtLeast(data.fleet.requests, 100);
        assert.sameMembers(
            data.thresholds.map((t: { key: string }) => t.key),
            ["tenant.error_rate", "tenant.latency_ms"],
        );

        const missing = await client.get(`/api/v1/platform/tenants/999999999/usage`).header("Authorization", `Bearer ${pat}`);
        missing.assertStatus(404);
        const bad = await client
            .get(`/api/v1/platform/tenants/${shop.id}/usage?range=2y`)
            .header("Authorization", `Bearer ${pat}`);
        bad.assertStatus(422);
    });

    test("series bands come from the one thresholds module, overrides included", ({ assert }) => {
        assert.deepEqual(seriesBands(["host.cpu_ratio", "http.rate"]), [
            { key: "host.cpu_ratio", direction: "above", ...band("cpu") },
        ]);
        assert.deepEqual(seriesBands(["pg.connections"], { maxConnections: 100 }), [
            { key: "pg.connections", direction: "above", warning: 80, critical: 90 },
        ]);
        assert.lengthOf(seriesBands(["pg.connections"]), 0, "no max_connections → no band");

        setThresholdOverrides(
            JSON.stringify({ cpu: { warning: 0.1, critical: 0.2 }, bogus: { warning: 1, critical: 2 }, disk: "x" }),
        );
        assert.deepEqual(band("cpu"), { warning: 0.1, critical: 0.2 });
        assert.equal(levelFor(0.15, band("cpu")), "warning");
        assert.deepEqual(band("disk"), { warning: 0.8, critical: 0.9 });
        setThresholdOverrides("{not json");
        assert.deepEqual(band("cpu"), { warning: 0.85, critical: 0.95 });
    });
});
