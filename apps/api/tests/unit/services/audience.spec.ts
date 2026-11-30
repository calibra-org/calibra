import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { computeAudienceWindow, toDayRange } from "#services/audience/report";
import { AUDIENCE_TZ, audienceToday, pruneAudience, rollupAudience } from "#services/audience/rollup";
import { isBotUserAgent, normalizePath, primaryLanguage, screenBucket, visitorHash } from "#services/audience/visit_ingest";
import { planBackfill, planVitals, seededRandom } from "#services/dev_demo_audience/backfill";
import { clearAudience, seedVisits } from "#tests/helpers/audience";
import { runInTestTenant, TEST_TENANT_ID } from "#tests/helpers/tenant";

/** Noon (Tehran) `daysAgo` days back, so every visit sits squarely inside one shop day. */
const noon = (daysAgo = 0) =>
    DateTime.now().setZone(AUDIENCE_TZ).startOf("day").minus({ days: daysAgo }).set({ hour: 12 }).toJSDate();
const day = (daysAgo = 0) => DateTime.now().setZone(AUDIENCE_TZ).minus({ days: daysAgo }).toISODate()!;

const daily = (dimension: string) =>
    db
        .connection("postgres_admin")
        .from("analytics_daily")
        .where({ tenant_id: TEST_TENANT_ID, dimension })
        .orderBy(["day", "key"]);

test.group("Audience — pure helpers", () => {
    test("normalizePath drops the query, folds /en, collapses ids and decodes", ({ assert }) => {
        assert.equal(normalizePath("/product/x?utm_source=a&token=b#frag"), "/product/x");
        assert.equal(normalizePath("/en"), "/");
        assert.equal(normalizePath("/en/category/phones/"), "/category/phones");
        assert.equal(normalizePath("/account/orders/1042"), "/account/orders/:id");
        assert.equal(normalizePath("/product/%DA%AF%D9%88%D8%B4%DB%8C"), "/product/گوشی");
        assert.equal(normalizePath("/product/%E0%A4%A"), "/product/%E0%A4%A");
        assert.equal(normalizePath("//double//slash"), "/double/slash");
        assert.lengthOf(normalizePath(`/${"a".repeat(400)}`), 255);
    });

    test("screen buckets, language subtags and the bot backstop", ({ assert }) => {
        assert.deepEqual([360, 480, 600, 1024, 1366, 1920].map(screenBucket), ["xs", "xs", "sm", "md", "lg", "xl"]);
        assert.isNull(screenBucket(null));
        assert.equal(primaryLanguage("fa-IR,fa;q=0.9,en;q=0.8"), "fa");
        assert.equal(primaryLanguage("en_US"), "en");
        assert.isNull(primaryLanguage("*"));
        assert.isTrue(isBotUserAgent("Mozilla/5.0 (compatible; bingbot/2.0)"));
        assert.isTrue(isBotUserAgent("HeadlessChrome/124"));
        assert.isFalse(isBotUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) Version/17.4 Safari/604.1"));
    });

    test("visitor hashes are keyed per shop and never echo the cookie", ({ assert }) => {
        const a = visitorHash(1, "cookieAAAAAAAAAAAAAAAA");
        assert.match(a, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
        assert.equal(a, visitorHash(1, "cookieAAAAAAAAAAAAAAAA"));
        assert.notEqual(a, visitorHash(2, "cookieAAAAAAAAAAAAAAAA"));
        assert.notInclude(a, "cookie");
    });

    test("toDayRange reads the picked calendar days and rejects inverted windows", ({ assert }) => {
        assert.deepEqual(toDayRange("2026-11-01", "2026-11-30T23:59:59.999Z"), { from: "2026-11-01", to: "2026-11-30" });
        assert.isNull(toDayRange("2026-11-30", "2026-11-01"));
        assert.isNull(toDayRange("nope", "2026-11-01"));
    });

    test("the demo backfill is deterministic and Iranian-realistic", ({ assert }) => {
        const input = {
            tenantId: 4,
            days: 30,
            now: new Date("2026-11-30T15:00:00Z"),
            products: ["a", "b", "c"],
            categories: ["phones"],
            members: [1, 2, 3],
            orders: [{ id: 9, createdAt: new Date("2026-11-20T10:00:00Z"), grandTotal: 5_000_000, customerId: 1, member: true }],
        };
        const plan = planBackfill(input);
        assert.deepEqual(planBackfill(input), plan);
        const mobile = plan.filter((s) => s.device === "mobile").length / plan.length;
        assert.isAbove(mobile, 0.74);
        assert.isBelow(mobile, 0.86);
        const android = plan.filter((s) => s.device === "mobile" && s.os === "android").length;
        assert.isAbove(android / plan.filter((s) => s.device === "mobile").length, 0.7);
        const sources = new Set(plan.map((s) => s.sourceName));
        for (const name of ["instagram", "telegram", "torob", "google"]) assert.isTrue(sources.has(name), name);
        const converted = plan.filter((s) => s.orderId !== null);
        assert.lengthOf(converted, 1);
        assert.equal(converted[0]!.customerId, 1);
        assert.equal(converted[0]!.paths.at(-1)!.path, "/checkout/success");
        assert.isTrue(plan.every((s) => s.startedAt.getTime() <= input.now.getTime()));
        assert.notEqual(seededRandom(1)(), seededRandom(2)());

        const vitals = planVitals(input.tenantId, plan, input.now);
        assert.deepEqual(planVitals(input.tenantId, plan, input.now), vitals);
        assert.equal(new Set(vitals.map((v) => v.metricId)).size, vitals.length, "metric ids are unique");
        assert.isTrue(vitals.every((v) => v.metricId.startsWith("demo-")));
        const lcp = vitals.filter((v) => v.metric === "LCP");
        const goodShare = lcp.filter((v) => v.rating === "good").length / lcp.length;
        assert.isAbove(goodShare, 0.4);
        assert.isBelow(goodShare, 0.9);
    });
});

test.group("Audience — rollup, report and retention", (group) => {
    group.each.setup(clearAudience);

    test("the rollup fans visits out to every dimension, idempotently", async ({ assert }) => {
        await seedVisits([
            { startedAt: noon(0), device: "mobile", paths: ["/", "/product/a", "/checkout"], checkout: true },
            { startedAt: noon(0), device: "mobile", source: "social", sourceName: "instagram", paths: ["/product/a"] },
            { startedAt: noon(0), device: "desktop", os: "windows", screen: "lg", isNew: false, customerId: null },
            { startedAt: noon(1), device: "tablet", os: "ios", browser: "safari", source: "marketplace", sourceName: "torob" },
        ]);

        const first = await rollupAudience(day(1), day(0));
        const again = await rollupAudience(day(1), day(0));
        assert.equal(first.rows, again.rows, "re-running rewrites the same rows");
        assert.include(again.tenants, TEST_TENANT_ID);

        const totals = await daily("total");
        assert.deepEqual(
            totals.map((r) => [r.sessions, r.pageviews, r.bounces, r.checkout_sessions]),
            [
                [1, 1, 1, 0],
                [3, 5, 2, 1],
            ],
        );
        const devices = await daily("device");
        assert.sameMembers(
            devices.map((r) => `${r.key}:${r.sessions}`),
            ["tablet:1", "desktop:1", "mobile:2"],
        );
        assert.sameMembers(
            (await daily("referrer")).map((r) => r.key),
            ["marketplace:torob", "direct:", "social:instagram"],
        );
        const pages = await daily("page");
        assert.equal(pages.find((r) => r.key === "/product/a")?.pageviews, 2);
        assert.equal((await daily("visitor")).find((r) => r.key === "returning")?.sessions, 1);
    });

    test("the rollup never touches days older than the raw retention", async ({ assert }) => {
        const old = DateTime.now().setZone(AUDIENCE_TZ).minus({ days: 120 }).toISODate()!;
        await db.connection("postgres_admin").table("analytics_daily").insert({
            tenant_id: TEST_TENANT_ID,
            day: old,
            dimension: "total",
            key: "",
            sessions: 42,
        });
        await rollupAudience(old, day(0));
        const kept = await db
            .connection("postgres_admin")
            .from("analytics_daily")
            .where({ day: old, dimension: "total" })
            .first();
        assert.equal(kept?.sessions, 42);
    });

    test("the report reads shares, members and conversion off the rollup", async ({ assert }) => {
        const { createShopper } = await import("#tests/helpers/shopper");
        const { createTaxableProduct } = await import("#tests/helpers/cart");
        const { makeDraftOrder, resetPhase05 } = await import("#tests/helpers/orders");
        await resetPhase05();
        const { customer } = await createShopper();
        const product = await createTaxableProduct({ regularPrice: 1_500_000 });
        const order = await makeDraftOrder({
            customerId: Number(customer.id),
            productId: Number(product.id),
            quantity: 2,
            price: 1_500_000,
        });
        await seedVisits([
            { startedAt: noon(0), device: "mobile", visitorHash: "00000000-0000-0000-0000-000000000001" },
            { startedAt: noon(0), device: "mobile", visitorHash: "00000000-0000-0000-0000-000000000001", isNew: false },
            {
                startedAt: noon(0),
                device: "mobile",
                customerId: Number(customer.id),
                checkout: true,
                orderId: Number(order.id),
                orderTotal: 3_000_000,
                paths: ["/product/a", "/checkout", "/checkout/success"],
            },
            { startedAt: noon(0), device: "desktop", os: "windows", screen: "xl" },
        ]);
        await rollupAudience(day(0), day(0));

        const report = await runInTestTenant(() => computeAudienceWindow({ from: day(0), to: day(0) }, "day"));
        assert.equal(report.totals.sessions, 4);
        assert.equal(report.totals.visitors, 3, "visitors are distinct, not summed");
        assert.equal(report.totals.mobile_share, 0.75);
        assert.equal(report.totals.desktop_share, 0.25);
        assert.equal(report.totals.member_share, 0.25);
        assert.equal(report.totals.conversion_rate, 0.25);
        assert.equal(report.totals.avg_order_value, 3_000_000);
        assert.deepEqual(
            report.devices.map((r) => r.key),
            ["mobile", "desktop", "tablet"],
        );
        assert.lengthOf(report.segments, 6);
        const memberMobile = report.segments.find((s) => s.device === "mobile" && s.audience === "member")!;
        assert.equal(memberMobile.sessions, 1);
        assert.equal(memberMobile.device_share, 0.3333);
        assert.lengthOf(report.intervals, 1);
        assert.equal(report.intervals[0]!.mobile, 3);
        assert.isNotNull(report.rolled_up_at);
    });

    test("retention prunes raw pageviews after 90 days and sessions after 13 months, never rollups", async ({ assert }) => {
        const now = new Date();
        await seedVisits([
            { startedAt: new Date(now.getTime() - 10 * 86_400_000) },
            { startedAt: new Date(now.getTime() - 100 * 86_400_000), paths: ["/", "/a"] },
            { startedAt: new Date(now.getTime() - 400 * 86_400_000) },
        ]);
        await db.connection("postgres_admin").table("analytics_daily").insert({
            tenant_id: TEST_TENANT_ID,
            day: "2024-01-01",
            dimension: "total",
            key: "",
            sessions: 7,
        });

        const pruned = await pruneAudience(now);
        assert.equal(pruned.events, 3, "the 100- and 400-day-old pageviews");
        assert.equal(pruned.sessions, 1, "only the 400-day-old visit");
        const admin = db.connection("postgres_admin");
        assert.lengthOf(await admin.from("analytics_sessions"), 2);
        assert.lengthOf(await admin.from("analytics_events"), 1);
        assert.lengthOf(await admin.from("analytics_daily"), 1);
    });

    test("audienceToday is the Tehran calendar day", ({ assert }) => {
        assert.equal(audienceToday(new Date("2026-11-29T21:00:00Z")), "2026-11-30");
        assert.equal(audienceToday(new Date("2026-11-29T20:00:00Z")), "2026-11-29");
    });
});
