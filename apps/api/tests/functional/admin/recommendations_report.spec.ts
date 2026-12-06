import cache from "@adonisjs/cache/services/main";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { DateTime } from "luxon";
import { randomUUID } from "node:crypto";

import Customer from "#models/customer";
import type User from "#models/user";
import { AUDIENCE_TZ } from "#services/audience/rollup";
import { REC_EVENT_KIND, REC_SOURCE, REC_WIDGET } from "#services/recs/codes";
import { rollupRecs } from "#services/recs/report";
import { REC_VARIANT, setRolloutPercent } from "#services/recs/rollout";
import SettingsService from "#services/settings_service";
import { makeUser } from "#tests/helpers/members";
import { clearRecsFixtures, createShopProduct, ensureOtherTenant, OTHER_TENANT_ID, seedOrder } from "#tests/helpers/recs";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";
import { truncateAndCleanup } from "#tests/helpers/truncate";

const ENDPOINT = "/api/v1/admin/reports/recommendations";
const admin = () => db.connection("postgres_admin");
const today = () => DateTime.now().setZone(AUDIENCE_TZ).toISODate()!;
const query = () => ({ date_from: DateTime.now().setZone(AUDIENCE_TZ).minus({ days: 6 }).toISODate()!, date_to: today() });

async function createUser(role: "owner" | "customer"): Promise<User> {
    const user = await makeUser({ email: `${role}-recs-report@raayti.dev`, passwordHash: "Passw0rd1!", role, locale: "fa" });
    await Customer.create({ userId: user.id, firstName: "S", lastName: "R", countryDefault: "IR" });
    return user;
}

async function dailyRow(overrides: Record<string, unknown>, tenantId = TEST_TENANT_ID) {
    await admin()
        .table("rec_daily")
        .insert({
            tenant_id: tenantId,
            day: today(),
            widget: REC_WIDGET.deals_for_you,
            source: REC_SOURCE.personal,
            variant: REC_VARIANT.treatment,
            ...overrides,
        });
}

/** One analysed, eligible visit (a distinct visitor) in `variant`, optionally with an add to cart. */
async function armVisit(options: {
    tenantId?: number;
    variant: "treatment" | "holdout";
    added: boolean;
    daysAgo?: number;
    orderId?: number;
}) {
    const at = new Date(Date.now() - (options.daysAgo ?? 0) * 86_400_000);
    const [row] = (await admin()
        .table("analytics_sessions")
        .insert({
            tenant_id: options.tenantId ?? TEST_TENANT_ID,
            visitor_hash: randomUUID(),
            started_at: at,
            last_seen_at: at,
            pageviews: 1,
            landing_path: "/",
            device: "mobile",
            os: "android",
            browser: "chrome",
            source: "direct",
            is_new_visitor: true,
            rec_variant: REC_VARIANT[options.variant],
            rec_eligible: true,
            cart_adds: options.added ? 1 : 0,
            order_id: options.orderId ?? null,
        })
        .returning("id")) as Array<{ id: number }>;
    return Number(row!.id);
}

test.group("Admin — GET /admin/reports/recommendations (D20)", (group) => {
    group.each.setup(async () => {
        const cleanup = await truncateAndCleanup();
        await clearRecsFixtures();
        await ensureOtherTenant();
        await admin().from("rec_platform_reads").delete();
        await new SettingsService().clearCache();
        await cache.clear();
        return cleanup;
    });

    test("unauthenticated → 401, a shopper → 403, a bad window → 422", async ({ client }) => {
        (await client.get(ENDPOINT).qs(query())).assertStatus(401);
        const shopper = await createUser("customer");
        (await client.get(ENDPOINT).qs(query()).withGuard("api").loginAs(shopper)).assertStatus(403);
        const owner = await createUser("owner");
        (await client.get(ENDPOINT).qs({ date_from: "x", date_to: "y" }).withGuard("api").loginAs(owner)).assertStatus(422);
    });

    test("the shop's numbers: impressions, CTR on viewable, fallback share; no other shop's rows", async ({ client, assert }) => {
        await setRolloutPercent(100);
        await dailyRow({ impressions: 100, viewable: 80, clicks: 8, adds: 2 });
        await dailyRow({ source: REC_SOURCE.fallback, variant: REC_VARIANT.holdout, impressions: 10, viewable: 10, clicks: 1 });
        await dailyRow({ impressions: 999, viewable: 999, clicks: 999 }, OTHER_TENANT_ID);
        const owner = await createUser("owner");
        const response = await client.get(ENDPOINT).qs(query()).withGuard("api").loginAs(owner);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const body = response.body();
        assert.deepInclude(body.totals, { impressions: 110, viewable: 90, clicks: 9, adds: 2, fallback_impressions: 10 });
        assert.closeTo(body.totals.ctr, 0.1, 1e-9);
        assert.deepEqual(body.daily, [{ day: today(), impressions: 110, clicks: 9 }]);
        assert.deepEqual(body.personalization, { enabled: true, in_rollout: true });
    });

    test("nothing about the experiment or other shops reaches the shop, even after a platform read", async ({
        client,
        assert,
    }) => {
        await setRolloutPercent(100);
        await armVisit({ variant: "holdout", added: false });
        await armVisit({ variant: "treatment", added: true });
        await armVisit({ tenantId: OTHER_TENANT_ID, variant: "holdout", added: true });
        await rollupRecs(new Date(), TEST_TENANT_ID);
        const owner = await createUser("owner");
        const response = await client.get(ENDPOINT).qs(query()).withGuard("api").loginAs(owner);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const body = response.body();
        for (const key of ["platform", "shop_estimate", "rolled_up_at"]) assert.notProperty(body, key);
        assert.notProperty(body.personalization, "rollout_percent");
        assert.notInclude(JSON.stringify(body), "holdout");
    });

    test("cache: cold miss, warm hit, the rollup's bust shows fresh numbers, still on spec", async ({ client, assert }) => {
        const owner = await createUser("owner");
        const cold = await client.get(ENDPOINT).qs(query()).withGuard("api").loginAs(owner);
        cold.assertStatus(200);
        assert.equal(cold.header("x-raayti-cache"), "miss");
        assert.equal(cold.body().totals.impressions, 0);

        await dailyRow({ impressions: 5, viewable: 5 });
        const warm = await client.get(ENDPOINT).qs(query()).withGuard("api").loginAs(owner);
        assert.equal(warm.header("x-raayti-cache"), "hit");
        assert.equal(warm.body().totals.impressions, 0, "served from the cache");

        await rollupRecs(new Date(), TEST_TENANT_ID);
        const fresh = await client.get(ENDPOINT).qs(query()).withGuard("api").loginAs(owner);
        assert.equal(fresh.header("x-raayti-cache"), "miss");
        assert.equal(fresh.body().totals.impressions, 5);
        fresh.assertAgainstApiSpec();
    });

    test("the rollup attributes same-visit orders: direct when the clicked product was bought", async ({ client, assert }) => {
        const clicked = await createShopProduct(TEST_TENANT_ID, { regularPrice: 100_000 });
        const other = await createShopProduct(TEST_TENANT_ID, { regularPrice: 100_000 });
        const clickAt = new Date(Date.now() - 10 * 60_000);
        const direct = await seedOrder({ lines: [{ productId: clicked }], createdAt: new Date() });
        const assisted = await seedOrder({ lines: [{ productId: other }], createdAt: new Date() });
        const staff = await seedOrder({ lines: [{ productId: clicked }], createdAt: new Date(), staff: true });
        await admin().from("orders").whereIn("id", [direct, assisted, staff]).update({ grand_total: 500_000 });
        await admin().from("order_line_items").where("order_id", direct).update({ total: 100_000 });
        for (const orderId of [direct, assisted, staff]) {
            const session = await armVisit({ variant: "treatment", added: true, orderId });
            await admin().table("rec_events").insert({
                tenant_id: TEST_TENANT_ID,
                occurred_at: clickAt,
                kind: REC_EVENT_KIND.click,
                widget: REC_WIDGET.deals_for_you,
                source: REC_SOURCE.personal,
                variant: REC_VARIANT.treatment,
                product_id: clicked,
                session_id: session,
            });
        }
        await dailyRow({
            impressions: 3,
            viewable: 3,
            clicks: 3,
            day: DateTime.fromJSDate(clickAt).setZone(AUDIENCE_TZ).toISODate(),
        });
        await rollupRecs(new Date(), TEST_TENANT_ID);
        const owner = await createUser("owner");
        const response = await client.get(ENDPOINT).qs(query()).withGuard("api").loginAs(owner);
        response.assertStatus(200);
        assert.deepInclude(response.body().totals, {
            orders_direct: 1,
            orders_assisted: 2,
            revenue_direct: 100_000,
            revenue_assisted: 1_000_000,
        });
    });

    test("the platform read pools shops once there is enough holdout data, and checks the split", async ({ assert }) => {
        const rows: Record<string, unknown>[] = [];
        const visit = (tenantId: number, variant: "treatment" | "holdout", added: boolean, daysAgo: number) => {
            const at = new Date(Date.now() - daysAgo * 86_400_000);
            rows.push({
                tenant_id: tenantId,
                visitor_hash: randomUUID(),
                started_at: at,
                last_seen_at: at,
                pageviews: 1,
                landing_path: "/",
                device: "mobile",
                os: "android",
                browser: "chrome",
                source: "direct",
                is_new_visitor: true,
                rec_variant: REC_VARIANT[variant],
                rec_eligible: true,
                cart_adds: added ? 1 : 0,
            });
        };
        for (const tenantId of [TEST_TENANT_ID, OTHER_TENANT_ID]) {
            for (let i = 0; i < 1800; i += 1) visit(tenantId, "treatment", i % 100 < 12, i === 0 ? 20 : 1);
            for (let i = 0; i < 200; i += 1) visit(tenantId, "holdout", i % 10 === 0, 1);
        }
        for (let i = 0; i < rows.length; i += 500)
            await admin()
                .table("analytics_sessions")
                .insert(rows.slice(i, i + 500));
        const { platform } = await rollupRecs(new Date(), TEST_TENANT_ID);
        assert.equal(platform.status, "ok");
        assert.equal(platform.shops, 2);
        assert.equal(platform.holdout.visitors, 400);
        assert.closeTo(platform.lift!, 0.2, 0.05);
        assert.isAtLeast(platform.data_days, 14);
    }).timeout(120_000);
});
