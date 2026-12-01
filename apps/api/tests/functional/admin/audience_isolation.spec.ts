import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { computeAudienceWindow } from "#services/audience/report";
import { AUDIENCE_TZ, rollupAudience } from "#services/audience/rollup";
import { recordVisit, visitorHash } from "#services/audience/visit_ingest";
import { recordVitals, resetVitalsRateCache } from "#services/audience/vitals_ingest";
import { computeVitalsReport } from "#services/audience/vitals_report";
import { bootstrapRoles } from "#services/db_roles";
import { currentTrx, runWithTenant } from "#services/tenant_context";
import env from "#start/env";
import { clearAudience, seedVisits, seedVitals } from "#tests/helpers/audience";

/**
 * Proves the Audience tables are tenant-isolated under the runtime role `calibra_app` (NOBYPASSRLS),
 * the production posture the superuser HTTP suite cannot reach: shop A's report and raw reads see
 * only A's visits, A's ingestion writes only A's rows, and the same cookie on two shops never links.
 */
const APP_CONNECTION = "audience_isolation_app";
const TENANT_A = 900_041;
const TENANT_B = 900_042;

async function seedTenant(id: number, slug: string, now: string): Promise<void> {
    const su = db.connection();
    const plan = await su.from("plans").where("key", "starter").firstOrFail();
    await su
        .table("tenants")
        .insert({
            id,
            slug,
            name: slug,
            status: "active",
            plan_id: Number(plan.id),
            db_tier: "shared",
            template_key: "default",
            currency_code: "IRR",
            primary_locale: "fa",
            created_at: now,
            updated_at: now,
        })
        .onConflict("id")
        .ignore();
}

function asTenant<T>(tenantId: number, fn: () => Promise<T>): Promise<T> {
    return db.connection(APP_CONNECTION).transaction(async (trx) => {
        await trx.rawQuery("SELECT set_config('app.current_tenant', ?, true)", [String(tenantId)]);
        return runWithTenant(BigInt(tenantId), trx, fn);
    });
}

const today = () => DateTime.now().setZone(AUDIENCE_TZ).toISODate()!;
const noon = () => DateTime.now().setZone(AUDIENCE_TZ).set({ hour: 12, minute: 0 }).toJSDate();

test.group("Audience tenant isolation (calibra_app)", (group) => {
    group.setup(async () => {
        const su = db.connection();
        await bootstrapRoles(su, {
            appUser: "calibra_app",
            appPassword: "calibra_app",
            adminUser: "calibra_admin",
            adminPassword: "calibra_admin",
        });
        const now = DateTime.utc().toSQL()!;
        await su
            .table("plans")
            .insert({ key: "starter", name: "Starter", db_tier: "shared", is_default: true, created_at: now, updated_at: now })
            .onConflict("key")
            .ignore();
        await seedTenant(TENANT_A, "audience-a", now);
        await seedTenant(TENANT_B, "audience-b", now);
        db.manager.add(APP_CONNECTION, {
            client: "pg",
            connection: {
                host: env.get("DB_HOST"),
                port: env.get("DB_PORT"),
                user: "calibra_app",
                password: "calibra_app",
                database: env.get("DB_DATABASE"),
            },
        });
        return async () => {
            await db.manager.close(APP_CONNECTION, true);
            await clearAudience();
            await db.connection().from("tenants").whereIn("id", [TENANT_A, TENANT_B]).delete();
        };
    });

    group.each.setup(async () => {
        await clearAudience();
        await seedVisits([
            { tenantId: TENANT_A, startedAt: noon(), device: "mobile" },
            { tenantId: TENANT_A, startedAt: noon(), device: "mobile" },
            { tenantId: TENANT_B, startedAt: noon(), device: "desktop" },
            { tenantId: TENANT_B, startedAt: noon(), device: "desktop" },
            { tenantId: TENANT_B, startedAt: noon(), device: "desktop" },
        ]);
        await rollupAudience(today(), today());
    });

    test("each shop's report sees only its own visits", async ({ assert }) => {
        const a = await asTenant(TENANT_A, () => computeAudienceWindow({ from: today(), to: today() }, "day"));
        const b = await asTenant(TENANT_B, () => computeAudienceWindow({ from: today(), to: today() }, "day"));
        assert.equal(a.totals.sessions, 2);
        assert.equal(a.totals.visitors, 2);
        assert.equal(a.totals.mobile_share, 1);
        assert.equal(b.totals.sessions, 3);
        assert.equal(b.totals.desktop_share, 1);
    });

    test("raw tables are fail-closed without a tenant and scoped with one", async ({ assert }) => {
        const unscoped = await db.connection(APP_CONNECTION).from("analytics_sessions");
        assert.lengthOf(unscoped, 0);
        const rows = await asTenant(TENANT_A, () => db.connection(APP_CONNECTION).from("analytics_sessions"));
        assert.lengthOf(rows, 0, "a bare query outside the request transaction has no GUC either");
        const scoped = await db.connection(APP_CONNECTION).transaction(async (trx) => {
            await trx.rawQuery("SELECT set_config('app.current_tenant', ?, true)", [String(TENANT_A)]);
            return trx.from("analytics_sessions");
        });
        assert.lengthOf(scoped, 2);
        assert.isTrue(scoped.every((row) => Number(row.tenant_id) === TENANT_A));
    });

    test("ingestion writes only to the acting shop, and one cookie never links two shops", async ({ assert }) => {
        const input = {
            visitorId: "sharedCookieAAAAAAAAAAA",
            path: "/",
            source: "direct" as const,
            device: "mobile" as const,
            os: "android",
            browser: "chrome",
            customerId: null,
        };
        await asTenant(TENANT_A, () => recordVisit(input));
        await asTenant(TENANT_B, () => recordVisit(input));
        const rows = await db
            .connection()
            .from("analytics_sessions")
            .whereIn("visitor_hash", [visitorHash(TENANT_A, input.visitorId), visitorHash(TENANT_B, input.visitorId)])
            .orderBy("tenant_id");
        assert.lengthOf(rows, 2);
        assert.equal(Number(rows[0].tenant_id), TENANT_A);
        assert.equal(Number(rows[1].tenant_id), TENANT_B);
        assert.notEqual(rows[0].visitor_hash, rows[1].visitor_hash);
        assert.isTrue(rows[1].is_new_visitor, "shop B has never seen this visitor");
    });

    test("Web Vitals: ingestion writes only the acting shop and each report reads only its own", async ({ assert }) => {
        resetVitalsRateCache();
        const batch = (id: string) => ({
            visitorId: "sharedCookieAAAAAAAAAAA",
            device: "mobile" as const,
            userAgent:
                "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36",
            metrics: [{ name: "LCP" as const, value: 1800, id, path: "/" }],
        });
        await asTenant(TENANT_A, () => recordVitals(batch("v6-same-id")));
        await asTenant(TENANT_B, () => recordVitals(batch("v6-same-id")));
        await seedVitals([{ tenantId: TENANT_B, metric: "LCP", value: 9000, rating: "poor" }]);

        const raw = await db.connection().from("analytics_vitals").whereIn("tenant_id", [TENANT_A, TENANT_B]);
        assert.lengthOf(raw, 3, "the same metric id on two shops is two rows");
        const unscoped = await db.connection(APP_CONNECTION).from("analytics_vitals");
        assert.lengthOf(unscoped, 0);

        const window = { from: today(), to: today() };
        const bare = await computeVitalsReport(db.connection(APP_CONNECTION), TENANT_A, window);
        assert.equal(bare.metrics[0]!.samples, 0, "a bare connection has no GUC: fail-closed");
        const crossRead = await asTenant(TENANT_A, () => computeVitalsReport(currentTrx(), TENANT_B, window));
        assert.equal(crossRead.metrics[0]!.samples, 0, "RLS hides shop B's rows inside shop A's transaction");
        const own = await asTenant(TENANT_A, () => computeVitalsReport(currentTrx(), TENANT_A, window));
        assert.equal(own.metrics[0]!.samples, 1);
        assert.equal(own.metrics[0]!.p75, 1800);
    });
});
