import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import {
    DomainProbeService,
    probeLimits,
    setDomainProbeAdapters,
    type ProbeAdapters,
} from "#services/platform/domain_probe_service";
import { invalidateTenantResolution } from "#services/platform/tenant_cache";
import { TenantRequestStats, tenantRequestStats } from "#services/platform/tenant_request_stats";
import { UsageRollupService } from "#services/platform/usage_rollup_service";
import { admin, operatorToken, provisionShop, resetPlatformFixtures, uid } from "#tests/helpers/platform";

/**
 * Usage telemetry (M6): the additive request-stats flush, the middleware counting served requests
 * (and never the early 503 gate), shop-admin sign-ins + activity, the idempotent daily rollup, and
 * the real domain recheck with scripted DNS / TLS adapters (no network) incl. the 504 budget.
 */
async function usage(tenantId: number, metric: string, day?: string): Promise<number | null> {
    const query = admin().from("tenant_usage_daily").where("tenant_id", tenantId).where("metric", metric);
    if (day) query.where("day", day);
    const row = await query.first();
    return row ? Number(row.value) : null;
}

const today = () => DateTime.now().setZone("Asia/Tehran").toISODate()!;

/** Scripted adapters for a healthy custom domain pointed at `target`. */
function healthyAdapters(target: string): ProbeAdapters {
    return {
        dns: { resolveCname: async () => [target], resolve4: async () => ["1.2.3.4"] },
        tls: async () => ({
            authorized: true,
            authorizationError: null,
            validTo: new Date("2027-03-01T00:00:00Z"),
            issuer: "R3",
        }),
    };
}

function offlineAdapters(): ProbeAdapters {
    const offline = () => Promise.reject(Object.assign(new Error("offline (tests)"), { code: "ENOTFOUND" }));
    return { dns: { resolveCname: offline, resolve4: offline }, tls: offline };
}

async function attach(client: ApiClient, pat: string, tenantId: number, domain: string) {
    const res = await client
        .post(`/api/v1/platform/tenants/${tenantId}/domains`)
        .header("Authorization", `Bearer ${pat}`)
        .json({ domain });
    res.assertStatus(201);
    return res.body().data;
}

test.group("Platform telemetry", (group) => {
    group.each.setup(async () => {
        tenantRequestStats.reset();
        await resetPlatformFixtures();
    });
    group.teardown(() => resetPlatformFixtures());
    group.each.teardown(() => {
        setDomainProbeAdapters(offlineAdapters());
        probeLimits.hardTimeoutMs = 8000;
    });

    test("flush is additive across two processes and keeps the latest admin activity", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const shop = await provisionShop(client, pat, uid(), { send_invite: false });
        const early = new Date("2026-11-20T08:00:00Z");
        const late = new Date("2026-11-21T08:00:00Z");

        const a = new TenantRequestStats();
        a.record(shop.id, 200, "/api/v1/admin/products", late);
        a.record(shop.id, 500, "/api/v1/products");
        const b = new TenantRequestStats();
        b.record(shop.id, 200, "/api/v1/products");
        b.record(shop.id, 502, "/api/v1/cart");
        b.record(shop.id, 401, "/api/v1/admin/orders", early);
        b.recordAdminLogin(shop.id, early);

        await a.flush();
        await b.flush();
        assert.equal(await usage(shop.id, "requests_total", today()), 5);
        assert.equal(await usage(shop.id, "requests_5xx", today()), 2);
        assert.equal(await usage(shop.id, "admin_requests", today()), 1);
        assert.equal(await usage(shop.id, "admin_logins", today()), 1);
        const tenant = await admin().from("tenants").where("id", shop.id).first();
        assert.equal(new Date(tenant.last_admin_activity_at).toISOString(), late.toISOString());
        assert.equal(a.size + b.size, 0);
        assert.equal(await b.flush(), 0);
    });

    test("the middleware counts served requests but never the early 503 gate", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const slug = uid();
        const shop = await provisionShop(client, pat, slug, { send_invite: false });
        tenantRequestStats.reset();

        (await client.get("/api/v1/products").header("X-Calibra-Tenant", slug)).assertStatus(200);
        await admin().from("tenants").where("id", shop.id).update({ status: "suspended" });
        await invalidateTenantResolution();
        (await client.get("/api/v1/products").header("X-Calibra-Tenant", slug)).assertStatus(503);

        await tenantRequestStats.flush();
        assert.equal(await usage(shop.id, "requests_total", today()), 1);
        assert.isNull(await usage(shop.id, "requests_5xx", today()));
    });

    test("a shop-admin sign-in and admin requests record logins and last activity", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const slug = uid();
        const shop = await provisionShop(client, pat, slug, { send_invite: false });
        await admin().from("tenants").where("id", shop.id).update({ last_admin_activity_at: null });
        tenantRequestStats.reset();

        const login = await client
            .post("/api/v1/auth/login")
            .header("X-Calibra-Tenant", slug)
            .json({ email: shop.owner_credentials.login, password: shop.owner_credentials.temporary_password });
        login.assertStatus(200);
        const token = login.body().token.value as string;
        (
            await client.get("/api/v1/admin/products").header("X-Calibra-Tenant", slug).header("Authorization", `Bearer ${token}`)
        ).assertStatus(200);

        await tenantRequestStats.flush();
        assert.equal(await usage(shop.id, "admin_logins", today()), 1);
        assert.equal(await usage(shop.id, "admin_requests", today()), 1);
        const tenant = await admin().from("tenants").where("id", shop.id).first();
        assert.isNotNull(tenant.last_admin_activity_at);
    });

    test("the daily rollup writes orders, GMV and gauges, and re-running overwrites", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const shop = await provisionShop(client, pat, uid(), { send_invite: false });
        const day = "2026-11-10";
        const inDay = DateTime.fromISO(`${day}T10:00:00`, { zone: "Asia/Tehran" }).toUTC().toISO()!;
        const nextDay = DateTime.fromISO("2026-11-11T00:30:00", { zone: "Asia/Tehran" }).toUTC().toISO()!;
        const order = (status: string, total: number, at: string, n: number) => ({
            tenant_id: shop.id,
            order_number: 900_000 + n,
            status,
            grand_total: total,
            currency: "IRR",
            created_at: at,
            updated_at: at,
        });
        const inserted = await admin()
            .table("orders")
            .insert([
                order("completed", 1_000, inDay, 1),
                order("processing", 2_500, inDay, 2),
                order("pending", 9_999, inDay, 3),
                order("completed", 7_000, nextDay, 4),
            ])
            .returning(["id"]);

        const service = new UsageRollupService();
        await service.rollupDay(day);
        await service.rollupDay(day);
        assert.equal(await usage(shop.id, "orders", day), 2);
        assert.equal(await usage(shop.id, "gmv", day), 3_500);
        assert.equal(await usage(shop.id, "owners", day), 1);
        assert.equal(await usage(shop.id, "products", day), 0);

        await admin().from("orders").where("id", Number(inserted[0].id)).delete();
        await service.rollupDay(day, { gauges: false });
        assert.equal(await usage(shop.id, "orders", day), 1);
        assert.equal(await usage(shop.id, "gmv", day), 2_500);
        const rows = await admin()
            .from("tenant_usage_daily")
            .where("tenant_id", shop.id)
            .where("day", day)
            .where("metric", "orders");
        assert.lengthOf(rows, 1);
        await admin().from("orders").where("tenant_id", shop.id).delete();
    });

    test("recheck runs the real probe and persists DNS, TLS and the certificate", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const slug = uid();
        const shop = await provisionShop(client, pat, slug, { send_invite: false });
        const created = await attach(client, pat, shop.id, `${slug}.example.com`);
        setDomainProbeAdapters(healthyAdapters(created.cname_target));

        const res = await client
            .post(`/api/v1/platform/tenants/${shop.id}/domains/${created.id}/recheck`)
            .header("Authorization", `Bearer ${pat}`);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const data = res.body().data;
        assert.equal(data.dns_status, "ok");
        assert.equal(data.tls_status, "active");
        assert.equal(data.cert_issuer, "R3");
        assert.equal(new Date(data.cert_expires_at).toISOString(), "2027-03-01T00:00:00.000Z");
        assert.isNotNull(data.verified_at);
        assert.isNotNull(data.last_checked_at);
        const audit = await admin().from("platform_audit_log").where("action", "domain.recheck").first();
        assert.equal(audit.payload.dns_status, "ok");
    });

    test("recheck answers 504 E_PROBE_TIMEOUT when the probe overruns its budget", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const slug = uid();
        const shop = await provisionShop(client, pat, slug, { send_invite: false });
        const created = await attach(client, pat, shop.id, `${slug}.example.com`);
        const hang = () => new Promise<never>(() => {});
        setDomainProbeAdapters({ dns: { resolveCname: hang, resolve4: hang }, tls: hang });
        probeLimits.hardTimeoutMs = 50;

        const res = await client
            .post(`/api/v1/platform/tenants/${shop.id}/domains/${created.id}/recheck`)
            .header("Authorization", `Bearer ${pat}`);
        res.assertStatus(504);
        assert.equal(res.body().errors[0].code, "E_PROBE_TIMEOUT");
    });

    test("the fleet sweep probes every custom domain and skips subdomains", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const slug = uid();
        const shop = await provisionShop(client, pat, slug, { send_invite: false });
        const first = await attach(client, pat, shop.id, `a-${slug}.example.com`);
        await attach(client, pat, shop.id, `b-${slug}.example.com`);

        const summary = await new DomainProbeService(healthyAdapters(first.cname_target)).recheckAll();
        assert.isAtLeast(summary.probed, 2);
        const rows = await admin().from("tenant_domains").where("tenant_id", shop.id).orderBy("id");
        const custom = rows.filter((r) => r.kind === "custom");
        assert.isTrue(custom.every((r) => r.dns_status === "ok" && r.tls_status === "active"));
        const sub = rows.find((r) => r.kind === "subdomain");
        assert.equal(sub.dns_status, "unknown");
        assert.isNull(sub.last_checked_at);
    });
});
