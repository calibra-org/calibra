import cache from "@adonisjs/cache/services/main";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { UserFactory } from "#factories/user_factory";
import Customer from "#models/customer";
import { AUDIENCE_TZ, rollupAudience } from "#services/audience/rollup";
import { clearAudience, seedVisits } from "#tests/helpers/audience";
import { createShopper } from "#tests/helpers/shopper";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

async function adminUser() {
    const admin = await UserFactory.apply("admin").create();
    await Customer.create({
        userId: admin.id,
        firstName: "Admin",
        lastName: "User",
        countryDefault: "IR",
        isPayingCustomer: false,
    });
    return admin;
}

const today = () => DateTime.now().setZone(AUDIENCE_TZ).toISODate()!;
const daysAgo = (n: number) => DateTime.now().setZone(AUDIENCE_TZ).minus({ days: n }).toISODate()!;
const noon = (n = 0) => DateTime.now().setZone(AUDIENCE_TZ).startOf("day").minus({ days: n }).set({ hour: 12 }).toJSDate();
const windowQuery = () => ({ date_from: daysAgo(6), date_to: `${today()}T23:59:59.999Z` });

async function seedShop() {
    const { customer } = await createShopper();
    await seedVisits([
        { startedAt: noon(0), device: "mobile", source: "social", sourceName: "instagram", paths: ["/product/a", "/product/b"] },
        { startedAt: noon(0), device: "mobile", source: "social", sourceName: "instagram", paths: ["/product/a"] },
        { startedAt: noon(1), device: "mobile", source: "marketplace", sourceName: "torob", paths: ["/product/b"] },
        {
            startedAt: noon(1),
            device: "mobile",
            customerId: Number(customer.id),
            isNew: false,
            checkout: true,
            paths: ["/", "/cart", "/checkout"],
        },
        {
            startedAt: noon(2),
            device: "desktop",
            os: "windows",
            browser: "edge",
            screen: "xl",
            source: "search",
            sourceName: "google",
        },
    ]);
    await rollupAudience(daysAgo(6), today());
}

test.group("GET /api/v1/admin/reports/audience", (group) => {
    group.each.setup(async () => {
        await clearAudience();
        await cache.clear();
    });

    test("rejects unauthenticated requests with 401", async ({ client }) => {
        const response = await client.get("/api/v1/admin/reports/audience").qs(windowQuery());
        response.assertStatus(401);
    });

    test("rejects non-admin sessions with 403", async ({ client }) => {
        const { user } = await createShopper();
        const response = await client.get("/api/v1/admin/reports/audience").qs(windowQuery()).withGuard("api").loginAs(user);
        response.assertStatus(403);
    });

    test("an empty shop answers with zeros and has_data false", async ({ client, assert }) => {
        const admin = await adminUser();
        const response = await client.get("/api/v1/admin/reports/audience").qs(windowQuery()).withGuard("api").loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const body = response.body();
        assert.isFalse(body.has_data);
        assert.equal(body.totals.sessions, 0);
        assert.lengthOf(body.intervals, 7, "the series is zero-filled");
        assert.deepEqual(
            body.devices.map((r: { key: string }) => r.key),
            ["mobile", "desktop", "tablet"],
        );
        assert.isNull(body.rolled_up_at);
    });

    test("returns totals, breakdowns, segments and the device series", async ({ client, assert }) => {
        await seedShop();
        const admin = await adminUser();
        const response = await client
            .get("/api/v1/admin/reports/audience")
            .qs({ ...windowQuery(), interval: "day" })
            .withGuard("api")
            .loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const body = response.body();
        assert.isTrue(body.has_data);
        assert.equal(body.totals.sessions, 5);
        assert.equal(body.totals.visitors, 5);
        assert.equal(body.totals.pageviews, 8);
        assert.equal(body.totals.mobile_share, 0.8);
        assert.equal(body.totals.member_share, 0.2);
        assert.equal(body.totals.new_visitor_share, 0.8);
        assert.equal(body.totals.checkout_rate, 0.2);
        assert.equal(body.totals.bounce_rate, 0.6);
        assert.equal(body.sources[0].key, "social");
        assert.equal(body.browsers.find((r: { key: string }) => r.key === "edge").sessions, 1);
        const memberMobile = body.segments.find(
            (s: { device: string; audience: string }) => s.device === "mobile" && s.audience === "member",
        );
        assert.equal(memberMobile.sessions, 1);
        assert.equal(memberMobile.device_share, 0.25);
        const todayPoint = body.intervals.find((p: { date: string }) => p.date === today());
        assert.equal(todayPoint.mobile, 2);
        assert.equal(todayPoint.desktop, 0);
        assert.isNotNull(body.rolled_up_at);
    });

    test("carries a comparison window when asked", async ({ client, assert }) => {
        await seedShop();
        const admin = await adminUser();
        const response = await client
            .get("/api/v1/admin/reports/audience")
            .qs({ date_from: today(), date_to: today(), compare_from: daysAgo(1), compare_to: daysAgo(1) })
            .withGuard("api")
            .loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        assert.equal(response.body().totals.sessions, 2);
        assert.equal(response.body().comparison.totals.sessions, 2);
    });

    test("rejects an inverted window with 422", async ({ client }) => {
        const admin = await adminUser();
        const response = await client
            .get("/api/v1/admin/reports/audience")
            .qs({ date_from: today(), date_to: daysAgo(3) })
            .withGuard("api")
            .loginAs(admin);
        response.assertStatus(422);
    });

    test("cache: a warm hit does not re-read, and the rollup busts it", async ({ client, assert }) => {
        await seedShop();
        const admin = await adminUser();
        const fetch = async () => {
            const response = await client.get("/api/v1/admin/reports/audience").qs(windowQuery()).withGuard("api").loginAs(admin);
            response.assertStatus(200);
            response.assertAgainstApiSpec();
            return response.body().totals.sessions as number;
        };

        assert.equal(await fetch(), 5, "cold miss computes and stores");
        await db
            .connection("postgres_admin")
            .from("analytics_daily")
            .where({ tenant_id: TEST_TENANT_ID, dimension: "total" })
            .update({ sessions: 999 });
        assert.equal(await fetch(), 5, "warm hit serves the cached window");

        await seedVisits([{ startedAt: noon(0), device: "tablet" }]);
        await rollupAudience(daysAgo(6), today());
        assert.equal(await fetch(), 6, "the rollup invalidated the shop's audience cache");
    });
});

test.group("GET /api/v1/admin/reports/audience/sources + /pages", (group) => {
    group.each.setup(async () => {
        await clearAudience();
        await cache.clear();
    });

    test("both tables require an admin", async ({ client }) => {
        const { user } = await createShopper();
        for (const path of ["sources", "pages"]) {
            (await client.get(`/api/v1/admin/reports/audience/${path}`).qs(windowQuery())).assertStatus(401);
            (
                await client.get(`/api/v1/admin/reports/audience/${path}`).qs(windowQuery()).withGuard("api").loginAs(user)
            ).assertStatus(403);
        }
    });

    test("sources rank by visits with category and name", async ({ client, assert }) => {
        await seedShop();
        const admin = await adminUser();
        const response = await client
            .get("/api/v1/admin/reports/audience/sources")
            .qs(windowQuery())
            .withGuard("api")
            .loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const rows = response.body().data;
        assert.deepEqual(rows[0], { ...rows[0], source: "social", name: "instagram", sessions: 2, share: 0.4 });
        assert.include(
            rows.map((r: { source: string; name: string | null }) => `${r.source}:${r.name}`),
            "direct:null",
        );
        assert.equal(response.body().meta.total, 4);
    });

    test("sources paginate and sort by conversion", async ({ client, assert }) => {
        await seedShop();
        const admin = await adminUser();
        const response = await client
            .get("/api/v1/admin/reports/audience/sources")
            .qs({ ...windowQuery(), limit: 2, page: 2, order_by: "conversion_rate", order_dir: "desc" })
            .withGuard("api")
            .loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        assert.lengthOf(response.body().data, 2);
        assert.deepEqual(response.body().meta, { page: 2, limit: 2, total: 4, lastPage: 2 });
    });

    test("landing pages and all pages", async ({ client, assert }) => {
        await seedShop();
        const admin = await adminUser();
        const landing = await client
            .get("/api/v1/admin/reports/audience/pages")
            .qs(windowQuery())
            .withGuard("api")
            .loginAs(admin);
        landing.assertStatus(200);
        landing.assertAgainstApiSpec();
        assert.deepEqual(
            landing.body().data.map((r: { path: string; sessions: number }) => `${r.path}:${r.sessions}`),
            ["/:2", "/product/a:2", "/product/b:1"],
        );

        const pages = await client
            .get("/api/v1/admin/reports/audience/pages")
            .qs({ ...windowQuery(), kind: "page", order_by: "pageviews" })
            .withGuard("api")
            .loginAs(admin);
        pages.assertStatus(200);
        pages.assertAgainstApiSpec();
        const productB = pages.body().data.find((r: { path: string }) => r.path === "/product/b");
        assert.equal(productB.pageviews, 2);
        assert.isTrue(pages.body().data.some((r: { path: string }) => r.path === "/checkout"));
    });

    test("format=csv downloads every row", async ({ client, assert }) => {
        await seedShop();
        const admin = await adminUser();
        const response = await client
            .get("/api/v1/admin/reports/audience/sources")
            .qs({ ...windowQuery(), format: "csv" })
            .withGuard("api")
            .loginAs(admin);
        response.assertStatus(200);
        assert.include(response.header("content-type"), "text/csv");
        const lines = response.text().trim().split("\n");
        assert.include(lines[0], "source");
        assert.lengthOf(lines, 5);
    });
});
