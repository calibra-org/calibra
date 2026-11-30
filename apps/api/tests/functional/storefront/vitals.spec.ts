import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { AUDIENCE_TZ } from "#services/audience/rollup";
import { visitorHash } from "#services/audience/visit_ingest";
import { keepSample } from "#services/audience/vitals";
import { resetVitalsRateCache, sampleDraw } from "#services/audience/vitals_ingest";
import { clearAudience, seedVisits } from "#tests/helpers/audience";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

const ENDPOINT = "/api/v1/storefront/vitals";
const ANDROID = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";
const VISITOR = "visitorVVVVVVVVVVVVVVV";

function batch(overrides: Record<string, unknown> = {}, metrics?: Array<Record<string, unknown>>) {
    return {
        visitor_id: VISITOR,
        device: "mobile",
        connection: "4g",
        user_agent: ANDROID,
        metrics: metrics ?? [
            {
                name: "LCP",
                value: 2700.4,
                id: "v6-1-lcp",
                path: "/en/product/gooshi?utm_source=x",
                nav: "navigate",
                target: "main>img.hero",
            },
            { name: "CLS", value: 0.0312345, id: "v6-1-cls", path: "/en/product/gooshi?utm_source=x", nav: "navigate" },
            { name: "TTFB", value: 310, id: "v6-1-ttfb", path: "/en/product/gooshi?utm_source=x", nav: "navigate" },
        ],
        ...overrides,
    };
}

const rows = () => db.connection("postgres_admin").from("analytics_vitals").orderBy("metric");
const tehranToday = () => DateTime.now().setZone(AUDIENCE_TZ).toISODate()!;

/** A visitor id whose draw today is kept (or dropped) at a 25% rate. */
function visitorFor(kept: boolean): string {
    for (let i = 0; i < 1000; i++) {
        const id = `sampleVisitor${String(i).padStart(9, "0")}`;
        const draw = sampleDraw(visitorHash(TEST_TENANT_ID, id), tehranToday());
        if (keepSample(draw, 0.25) === kept) return id;
    }
    throw new Error("no visitor found");
}

test.group("POST /api/v1/storefront/vitals — ingestion", (group) => {
    group.each.setup(async () => {
        await clearAudience();
        resetVitalsRateCache();
    });

    test("stores each metric with the normalized path, page type and a server-derived rating", async ({ client, assert }) => {
        const response = await client.post(ENDPOINT).json(batch());
        response.assertStatus(204);

        const stored = await rows();
        assert.deepEqual(
            stored.map((r) => [r.metric, Number(r.value), r.rating, r.path, r.page_type, r.device, r.connection]),
            [
                ["CLS", 0.0312, "good", "/product/gooshi", "product", "mobile", "4g"],
                ["LCP", 2700, "ni", "/product/gooshi", "product", "mobile", "4g"],
                ["TTFB", 310, "good", "/product/gooshi", "product", "mobile", "4g"],
            ],
        );
        assert.equal(stored.find((r) => r.metric === "LCP")!.target, "main>img.hero");
        assert.isTrue(stored.every((r) => Number(r.tenant_id) === TEST_TENANT_ID));
    });

    test("a re-reported metric id updates its row instead of adding one", async ({ client, assert }) => {
        await client.post(ENDPOINT).json(batch({}, [{ name: "INP", value: 120, id: "v6-2-inp", path: "/" }]));
        await client.post(ENDPOINT).json(batch({}, [{ name: "INP", value: 640, id: "v6-2-inp", path: "/" }]));
        const stored = await rows();
        assert.lengthOf(stored, 1);
        assert.equal(Number(stored[0].value), 640);
        assert.equal(stored[0].rating, "poor");
    });

    test("links the visitor's open session", async ({ client, assert }) => {
        const [sessionId] = await seedVisits([{ visitorHash: visitorHash(TEST_TENANT_ID, VISITOR), paths: ["/"] }]);
        await client.post(ENDPOINT).json(batch({}, [{ name: "FCP", value: 900, id: "v6-3-fcp", path: "/" }]));
        const [row] = await rows();
        assert.equal(Number(row.session_id), sessionId);
    });

    test("bots and out-of-range values are dropped with a 204", async ({ client, assert }) => {
        (await client.post(ENDPOINT).json(batch({ user_agent: "Googlebot/2.1 (+http://www.google.com/bot.html)" }))).assertStatus(
            204,
        );
        (await client.post(ENDPOINT).json(batch({}, [{ name: "CLS", value: 80, id: "v6-4-cls", path: "/" }]))).assertStatus(204);
        assert.lengthOf(await rows(), 0);
    });

    test("a busy shop keeps one visitor in four, decided per visitor and day", async ({ client, assert }) => {
        await db
            .connection("postgres_admin")
            .table("analytics_daily")
            .insert({ tenant_id: TEST_TENANT_ID, day: tehranToday(), dimension: "total", key: "", pageviews: 25_000 });
        const out = visitorFor(false);
        const kept = visitorFor(true);
        (await client.post(ENDPOINT).json(batch({ visitor_id: out }))).assertStatus(204);
        assert.lengthOf(await rows(), 0);
        (await client.post(ENDPOINT).json(batch({ visitor_id: kept }))).assertStatus(204);
        assert.lengthOf(await rows(), 3);
    });

    test("rejects a malformed batch with 422", async ({ client }) => {
        (await client.post(ENDPOINT).json(batch({ device: "watch" }))).assertStatus(422);
        (await client.post(ENDPOINT).json(batch({}, []))).assertStatus(422);
        (await client.post(ENDPOINT).json(batch({}, [{ name: "FID", value: 1, id: "x", path: "/" }]))).assertStatus(422);
        (await client.post(ENDPOINT).json(batch({}, [{ name: "LCP", value: 1, id: "x", path: "no-slash" }]))).assertStatus(422);
    });
});
