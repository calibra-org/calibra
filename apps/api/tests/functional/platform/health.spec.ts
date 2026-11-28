import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { HealthScoreService } from "#services/platform/health_score_service";
import { admin, createPricedPlan, operatorToken, provisionShop, resetPlatformFixtures, uid } from "#tests/helpers/platform";

/**
 * Health (M7): the per-shop endpoint + recompute (rate limit), persistence of the snapshot and the
 * denormalized columns, the fleet list's health filter / sort, the overview distribution, the
 * attention `certs` + `going_quiet` sections, and the batch loader's fixed query count (no N+1).
 */
function api(client: ApiClient, pat: string, method: "get" | "post", path: string) {
    return client[method](`/api/v1/platform/${path}`).header("Authorization", `Bearer ${pat}`);
}

/** A cp- shop backdated so the activity signal is available, with optional plan caps. */
async function agedShop(client: ApiClient, pat: string, limits: Record<string, number> = {}) {
    const plan = await createPricedPlan({ monthly_price: 0, yearly_price: 0 });
    await admin()
        .from("plans")
        .where("id", plan.id)
        .update({ limits: JSON.stringify(limits) });
    const shop = await provisionShop(client, pat, uid(), { plan_key: plan.key, send_invite: false });
    await admin()
        .from("tenants")
        .where("id", shop.id)
        .update({ created_at: DateTime.utc().minus({ days: 60 }).toSQL(), last_admin_activity_at: DateTime.utc().toSQL() });
    return shop;
}

async function addDomain(tenantId: number, domain: string, fields: Record<string, unknown>) {
    await admin()
        .table("tenant_domains")
        .insert({
            tenant_id: tenantId,
            domain,
            kind: "custom",
            is_primary: false,
            tls_status: "active",
            dns_status: "ok",
            created_at: DateTime.utc().minus({ days: 10 }).toSQL(),
            updated_at: DateTime.utc().toSQL(),
            ...fields,
        });
}

test.group("Platform health", (group) => {
    group.each.setup(() => resetPlatformFixtures());
    group.teardown(() => resetPlatformFixtures());

    test("health endpoints require an operator token", async ({ client }) => {
        (await client.get("/api/v1/platform/tenants/1/health")).assertStatus(401);
        (await client.post("/api/v1/platform/tenants/1/health/recompute")).assertStatus(401);
    });

    test("GET health computes live for a never-scored shop; 404 for an unknown one", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const shop = await agedShop(client, pat);
        const res = await api(client, pat, "get", `tenants/${shop.id}/health`);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const data = res.body().data;
        assert.isNull(data.computed_at);
        assert.sameMembers(
            data.signals.map((s: { key: string }) => s.key),
            ["domains", "activity", "errors", "limits"],
        );
        assert.equal(data.band, "healthy");
        assert.lengthOf(await admin().from("tenant_health_snapshots").where("tenant_id", shop.id), 0);
        (await api(client, pat, "get", "tenants/987654321/health")).assertStatus(404);
    });

    test("recompute persists today's snapshot + the shop columns and is rate-limited", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const shop = await agedShop(client, pat, { max_products: 0, max_staff: 1 });
        await addDomain(shop.id, `${uid()}.example.com`, { cert_expires_at: DateTime.utc().minus({ days: 1 }).toSQL() });

        const res = await api(client, pat, "post", `tenants/${shop.id}/health/recompute`);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const data = res.body().data;
        assert.isString(data.computed_at);
        assert.include(data.flags, "cert_expired");
        assert.include(data.flags, "over_limit:staff");
        assert.isAtMost(data.score, 49);
        assert.equal(data.band, "critical");
        assert.lengthOf(data.history, 1);

        const tenant = await admin().from("tenants").where("id", shop.id).first();
        assert.equal(tenant.health_score, data.score);
        assert.equal(tenant.health_band, "critical");
        const snapshots = await admin().from("tenant_health_snapshots").where("tenant_id", shop.id);
        assert.lengthOf(snapshots, 1);
        assert.equal(snapshots[0].signals.version, 1);

        const again = await api(client, pat, "post", `tenants/${shop.id}/health/recompute`);
        again.assertStatus(409);
        assert.equal(again.body().errors[0].code, "E_BUSY");
    });

    test("the fleet list filters by band (unknown = never scored) and sorts by score", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const good = await agedShop(client, pat);
        const bad = await agedShop(client, pat);
        const fresh = await agedShop(client, pat);
        await addDomain(bad.id, `${uid()}.example.com`, { tls_status: "failed", dns_status: "mismatch" });
        const service = new HealthScoreService();
        await service.recompute(good.id);
        await service.recompute(bad.id);

        const warn = await api(client, pat, "get", "tenants?health=warning&q=cp-");
        warn.assertStatus(200);
        warn.assertAgainstApiSpec();
        const warnIds = warn.body().data.map((r: { id: number }) => r.id);
        assert.include(warnIds, bad.id);
        assert.notInclude(warnIds, good.id);

        const unknown = await api(client, pat, "get", "tenants?health=unknown&q=cp-");
        const unknownIds = unknown.body().data.map((r: { id: number }) => r.id);
        assert.include(unknownIds, fresh.id);
        assert.notInclude(unknownIds, good.id);
        assert.isNull(unknown.body().data.find((r: { id: number }) => r.id === fresh.id).health);

        const sorted = await api(
            client,
            pat,
            "get",
            "tenants?q=cp-&sort[]=health_score:asc&filter[]=health_band:in:healthy%2Cwarning",
        );
        sorted.assertStatus(200);
        const rows = sorted.body().data as Array<{ id: number; health: { score: number } }>;
        assert.deepEqual(
            rows.map((r) => r.id),
            [bad.id, good.id],
        );
        assert.isBelow(rows[0].health.score, rows[1].health.score);
    });

    test("overview carries the health distribution; attention lists certificates and quiet shops", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const quiet = await agedShop(client, pat);
        await admin()
            .from("tenants")
            .where("id", quiet.id)
            .update({ last_admin_activity_at: DateTime.utc().minus({ days: 40 }).toSQL() });
        const certShop = await agedShop(client, pat);
        const expiring = `${uid()}.example.com`;
        await addDomain(certShop.id, expiring, { cert_expires_at: DateTime.utc().plus({ days: 5 }).toSQL() });
        await addDomain(certShop.id, `${uid()}.example.com`, { dns_status: "unknown", tls_status: "pending" });
        const service = new HealthScoreService();
        await service.recompute(quiet.id);
        await service.recompute(certShop.id);

        const overview = await api(client, pat, "get", "overview");
        overview.assertStatus(200);
        overview.assertAgainstApiSpec();
        const health = overview.body().data.health;
        assert.isAtLeast(health.healthy + health.warning + health.critical, 2);

        const attention = await api(client, pat, "get", "overview/attention");
        attention.assertStatus(200);
        attention.assertAgainstApiSpec();
        const { certs, going_quiet: goingQuiet } = attention.body().data;
        const cert = certs.find((c: { domain: string }) => c.domain === expiring);
        assert.equal(cert.issue, "cert_expiring");
        assert.equal(cert.tenant.id, certShop.id);
        assert.lengthOf(
            certs.filter((c: { tenant: { id: number } }) => c.tenant.id === certShop.id),
            1,
        );
        const quietRow = goingQuiet.find((g: { tenant: { id: number } }) => g.tenant.id === quiet.id);
        assert.isNumber(quietRow.health_score);
        assert.isString(quietRow.last_admin_activity_at);
        assert.isUndefined(goingQuiet.find((g: { tenant: { id: number } }) => g.tenant.id === certShop.id));
    });

    test("the batch loader issues a fixed number of queries regardless of batch size", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const one = await agedShop(client, pat);
        const ids = [one.id, (await agedShop(client, pat)).id, (await agedShop(client, pat)).id];
        const service = new HealthScoreService();
        await service.computeBatch([one.id]);
        const single = service.lastQueryCount;
        const results = await service.computeBatch(ids);
        assert.equal(service.lastQueryCount, single);
        assert.equal(results.size, 3);
    });

    test("runAll scores live shops, skips archived ones and prunes old snapshots", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const live = await agedShop(client, pat);
        const archived = await agedShop(client, pat);
        await admin().from("tenants").where("id", archived.id).update({ status: "archived" });
        await admin()
            .table("tenant_health_snapshots")
            .insert({
                tenant_id: live.id,
                day: "2025-01-01",
                score: 10,
                band: "critical",
                signals: JSON.stringify({ version: 1 }),
            });

        const summary = await new HealthScoreService().runAll();
        assert.isAtLeast(summary.computed, 1);
        assert.isAtLeast(summary.pruned, 1);
        const liveRows = await admin().from("tenant_health_snapshots").where("tenant_id", live.id);
        assert.lengthOf(liveRows, 1);
        assert.lengthOf(await admin().from("tenant_health_snapshots").where("tenant_id", archived.id), 0);
    });
});
