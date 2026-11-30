import cache from "@adonisjs/cache/services/main";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { UserFactory } from "#factories/user_factory";
import Customer from "#models/customer";
import { AUDIENCE_TZ, pruneAudience, rollupAudience } from "#services/audience/rollup";
import { resetVitalsRateCache } from "#services/audience/vitals_ingest";
import { clearAudience, seedVitals, type SeedVital } from "#tests/helpers/audience";
import { createShopper } from "#tests/helpers/shopper";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

const ENDPOINT = "/api/v1/admin/reports/audience/vitals";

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

const tehran = () => DateTime.now().setZone(AUDIENCE_TZ);
const today = () => tehran().toISODate()!;
const daysAgo = (n: number) => tehran().minus({ days: n }).toISODate()!;
const noon = (n = 0) => tehran().startOf("day").minus({ days: n }).set({ hour: 12 }).toJSDate();
const windowQuery = () => ({ date_from: daysAgo(6), date_to: `${today()}T23:59:59.999Z` });

/** Four LCPs on the home page (mobile) + two slow product views (desktop) today, one LCP a week before. */
async function seedShop() {
    const samples: SeedVital[] = [
        { metric: "LCP", value: 1000, rating: "good", occurredAt: noon(0) },
        { metric: "LCP", value: 2000, rating: "good", occurredAt: noon(0) },
        { metric: "LCP", value: 3000, rating: "ni", occurredAt: noon(1) },
        { metric: "LCP", value: 4000, rating: "ni", occurredAt: noon(1) },
        {
            metric: "LCP",
            value: 5200,
            rating: "poor",
            path: "/product/x",
            pageType: "product",
            device: "desktop",
            occurredAt: noon(0),
        },
        {
            metric: "LCP",
            value: 6000,
            rating: "poor",
            path: "/product/x",
            pageType: "product",
            device: "desktop",
            occurredAt: noon(0),
        },
        {
            metric: "CLS",
            value: 0.3,
            rating: "poor",
            path: "/product/x",
            pageType: "product",
            device: "desktop",
            occurredAt: noon(0),
        },
        {
            metric: "CLS",
            value: 0.3,
            rating: "poor",
            path: "/product/x",
            pageType: "product",
            device: "desktop",
            occurredAt: noon(0),
        },
        {
            metric: "INP",
            value: 600,
            rating: "poor",
            path: "/product/x",
            pageType: "product",
            device: "desktop",
            occurredAt: noon(0),
        },
        { metric: "INP", value: 100, rating: "good", occurredAt: noon(0) },
        { metric: "LCP", value: 1500, rating: "good", occurredAt: noon(8) },
    ];
    await seedVitals(samples);
    await rollupAudience(daysAgo(10), today());
}

test.group("GET /api/v1/admin/reports/audience/vitals", (group) => {
    group.each.setup(async () => {
        await clearAudience();
        await cache.clear();
        resetVitalsRateCache();
    });

    test("rejects unauthenticated requests with 401", async ({ client }) => {
        (await client.get(ENDPOINT).qs(windowQuery())).assertStatus(401);
    });

    test("rejects non-admin sessions with 403", async ({ client }) => {
        const { user } = await createShopper();
        (await client.get(ENDPOINT).qs(windowQuery()).withGuard("api").loginAs(user)).assertStatus(403);
    });

    test("a shop with no samples answers has_data false with empty cells", async ({ client, assert }) => {
        const admin = await adminUser();
        const response = await client.get(ENDPOINT).qs(windowQuery()).withGuard("api").loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const body = response.body();
        assert.isFalse(body.has_data);
        assert.deepEqual(
            body.metrics.map((m: { metric: string; p75: number | null }) => [m.metric, m.p75]),
            [
                ["LCP", null],
                ["INP", null],
                ["CLS", null],
                ["FCP", null],
                ["TTFB", null],
            ],
        );
        assert.equal(body.sample_rate, 1);
        assert.lengthOf(body.intervals, 7);
    });

    test("reports exact p75s, rating counts, slices, worst pages and the daily trend", async ({ client, assert }) => {
        await seedShop();
        const admin = await adminUser();
        const response = await client.get(ENDPOINT).qs(windowQuery()).withGuard("api").loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const body = response.body();
        assert.isTrue(body.has_data);
        assert.isTrue(body.exact);

        const lcp = body.metrics.find((m: { metric: string }) => m.metric === "LCP");
        assert.equal(lcp.samples, 6);
        assert.equal(lcp.p75, 4900, "percentile_cont over 1000…6000");
        assert.equal(lcp.rating, "poor");
        assert.deepEqual([lcp.good, lcp.ni, lcp.poor], [2, 2, 2]);
        assert.equal(lcp.previous_p75, 1500);

        assert.deepEqual(
            body.devices.map((d: { key: string; views: number }) => [d.key, d.views]),
            [
                ["mobile", 4],
                ["desktop", 2],
            ],
        );
        assert.deepEqual(
            body.page_types.map((d: { key: string }) => d.key),
            ["home", "product"],
        );
        assert.equal(body.pages[0].path, "/product/x");
        assert.equal(body.pages[0].poor_share, 1);
        assert.equal(body.pages[1].path, "/");

        const todayPoint = body.intervals.find((p: { date: string }) => p.date === today());
        const yesterday = body.intervals.find((p: { date: string }) => p.date === daysAgo(1));
        assert.equal(yesterday.LCP, 3750);
        assert.isNumber(todayPoint.LCP);
        assert.isNull(todayPoint.TTFB);
        assert.deepEqual(
            body.thresholds.map((t: { metric: string }) => t.metric),
            ["LCP", "INP", "CLS", "FCP", "TTFB"],
        );
    });

    test("an old window falls back to the daily rollup and says so", async ({ client, assert }) => {
        const old = DateTime.now().setZone(AUDIENCE_TZ).minus({ days: 40 }).toISODate()!;
        await db
            .connection("postgres_admin")
            .table("analytics_vitals_daily")
            .insert([
                {
                    tenant_id: TEST_TENANT_ID,
                    day: old,
                    metric: "LCP",
                    dimension: "total",
                    key: "",
                    samples: 3,
                    p75: 1000,
                    good: 3,
                },
                {
                    tenant_id: TEST_TENANT_ID,
                    day: DateTime.fromISO(old).plus({ days: 1 }).toISODate()!,
                    metric: "LCP",
                    dimension: "total",
                    key: "",
                    samples: 1,
                    p75: 3000,
                    ni: 1,
                },
            ]);
        const admin = await adminUser();
        const response = await client
            .get(ENDPOINT)
            .qs({ date_from: old, date_to: DateTime.fromISO(old).plus({ days: 1 }).toISODate()! })
            .withGuard("api")
            .loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const lcp = response.body().metrics.find((m: { metric: string }) => m.metric === "LCP");
        assert.isFalse(response.body().exact);
        assert.equal(lcp.p75, 1500, "sample-weighted mean of the daily p75s");
        assert.equal(lcp.samples, 4);
    });

    test("cached per window: a warm hit skips the query and the rollup busts it", async ({ client, assert }) => {
        await seedShop();
        const admin = await adminUser();
        const first = await client.get(ENDPOINT).qs(windowQuery()).withGuard("api").loginAs(admin);
        const lcpOf = (body: { metrics: Array<{ metric: string; samples: number }> }) =>
            body.metrics.find((m) => m.metric === "LCP")!.samples;
        assert.equal(lcpOf(first.body()), 6);

        await seedVitals([{ metric: "LCP", value: 900, occurredAt: noon(0) }]);
        const warm = await client.get(ENDPOINT).qs(windowQuery()).withGuard("api").loginAs(admin);
        warm.assertAgainstApiSpec();
        assert.equal(lcpOf(warm.body()), 6, "served from cache");

        await rollupAudience(today(), today());
        const fresh = await client.get(ENDPOINT).qs(windowQuery()).withGuard("api").loginAs(admin);
        assert.equal(lcpOf(fresh.body()), 7, "the rollup busted the Audience tag");
    });

    test("the rejected window answers 422", async ({ client }) => {
        const admin = await adminUser();
        const response = await client
            .get(ENDPOINT)
            .qs({ date_from: today(), date_to: daysAgo(3) })
            .withGuard("api")
            .loginAs(admin);
        response.assertStatus(422);
    });
});

test.group("Web Vitals retention", (group) => {
    group.each.setup(() => clearAudience());

    test("prune drops raw samples past 30 days and daily rollups past 13 months", async ({ assert }) => {
        await seedVitals([
            { occurredAt: DateTime.now().minus({ days: 31 }).toJSDate() },
            { occurredAt: DateTime.now().minus({ days: 29 }).toJSDate() },
        ]);
        const admin = db.connection("postgres_admin");
        await admin.table("analytics_vitals_daily").insert([
            { tenant_id: TEST_TENANT_ID, day: daysAgo(400), metric: "LCP", dimension: "total", key: "", samples: 1, p75: 1 },
            { tenant_id: TEST_TENANT_ID, day: daysAgo(300), metric: "LCP", dimension: "total", key: "", samples: 1, p75: 1 },
        ]);
        const result = await pruneAudience();
        assert.equal(result.vitals, 1);
        assert.equal(result.vitalsDaily, 1);
        assert.lengthOf(await admin.from("analytics_vitals"), 1);
        assert.lengthOf(await admin.from("analytics_vitals_daily"), 1);
    });

    test("a rollup never erases a day older than the raw window", async ({ assert }) => {
        const admin = db.connection("postgres_admin");
        await admin
            .table("analytics_vitals_daily")
            .insert({
                tenant_id: TEST_TENANT_ID,
                day: daysAgo(45),
                metric: "LCP",
                dimension: "total",
                key: "",
                samples: 9,
                p75: 2,
            });
        await rollupAudience(daysAgo(60), today());
        assert.lengthOf(await admin.from("analytics_vitals_daily").where("day", daysAgo(45)), 1);
    });
});
