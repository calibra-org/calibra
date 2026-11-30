import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MetricWithAttribution } from "web-vitals/attribution";

import { buildVitals, isVitalsBeacon } from "#/lib/audience/visit";
import { MAX_BATCH, pathOf, shouldQueue, toEntry, type VitalEntry, VitalsQueue } from "#/lib/audience/vitals";

const ANDROID = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";
const VISITOR = "AAAAAAAAAAAAAAAAAAAAAA";

const metric = (overrides: Record<string, unknown>) => overrides as unknown as MetricWithAttribution;

describe("toEntry", () => {
    it("keeps the LCP element, rounds ms and takes the path from the navigation URL", () => {
        const entry = toEntry(
            metric({
                name: "LCP",
                value: 1840.6,
                id: "v6-1-2",
                navigationType: "navigate",
                navigationURL: "https://electro.shop.ir/product/gooshi?utm_source=x",
                attribution: { target: "main>img.hero" },
            }),
            "/fallback",
        );
        assert.deepEqual(entry, { n: "LCP", v: 1841, id: "v6-1-2", p: "/product/gooshi", nav: "navigate", t: "main>img.hero" });
    });

    it("keeps four decimals of CLS and its shift source", () => {
        const entry = toEntry(
            metric({
                name: "CLS",
                value: 0.123456,
                id: "c",
                navigationType: "soft-navigation",
                attribution: { largestShiftTarget: "#grid" },
            }),
            "/deals",
        );
        assert.equal(entry.v, 0.1235);
        assert.equal(entry.p, "/deals");
        assert.equal(entry.t, "#grid");
    });

    it("takes the interaction target for INP and none for TTFB", () => {
        assert.equal(
            toEntry(metric({ name: "INP", value: 96, id: "i", attribution: { interactionTarget: "button.add" } }), "/").t,
            "button.add",
        );
        assert.equal(toEntry(metric({ name: "TTFB", value: 300, id: "t", attribution: {} }), "/").t, undefined);
    });

    it("skips a soft navigation's TTFB, which is always 0", () => {
        assert.equal(shouldQueue({ name: "TTFB", navigationType: "soft-navigation" }), false);
        assert.equal(shouldQueue({ name: "TTFB", navigationType: "navigate" }), true);
        assert.equal(shouldQueue({ name: "FCP", navigationType: "soft-navigation" }), true);
    });

    it("pathOf falls back on a missing or broken URL", () => {
        assert.equal(pathOf(undefined, "/x"), "/x");
        assert.equal(pathOf("not a url", "/x"), "/x");
        assert.equal(pathOf("https://a.b/", "/x"), "/");
    });
});

describe("VitalsQueue", () => {
    const entry = (id: string, v = 1): VitalEntry => ({ n: "CLS", v, id, p: "/" });

    it("keeps the latest report per metric id", () => {
        const queue = new VitalsQueue();
        queue.add(entry("a", 0.05));
        queue.add(entry("a", 0.2));
        assert.equal(queue.size, 1);
        assert.deepEqual(queue.drain(), [[entry("a", 0.2)]]);
        assert.equal(queue.size, 0);
    });

    it("drains in batches the API accepts", () => {
        const queue = new VitalsQueue();
        for (let i = 0; i < MAX_BATCH + 3; i++) queue.add(entry(`m${i}`));
        const batches = queue.drain();
        assert.deepEqual(
            batches.map((b) => b.length),
            [MAX_BATCH, 3],
        );
    });
});

describe("buildVitals", () => {
    const headers =
        (values: Record<string, string>) =>
        (name: string): string | null =>
            values[name] ?? null;
    const build = (body: Record<string, unknown>, values: Record<string, string> = {}) =>
        buildVitals({ body, get: headers({ "user-agent": ANDROID, ...values }), visitorId: VISITOR });

    it("tells a vitals beacon from a pageview", () => {
        assert.equal(isVitalsBeacon({ k: "v", m: [] }), true);
        assert.equal(isVitalsBeacon({ p: "/" }), false);
        assert.equal(isVitalsBeacon(null), false);
    });

    it("forwards well-formed metrics with the device and connection, query dropped", () => {
        const decision = build({
            k: "v",
            t: 5,
            c: "3g",
            m: [
                { n: "LCP", v: 2100, id: "v6-1", p: "/product/x?utm_source=ig", nav: "navigate", t: "img" },
                { n: "FID", v: 3, id: "v6-2", p: "/" },
                { n: "CLS", v: -1, id: "v6-3", p: "/" },
                { n: "INP", v: 80, id: "bad id!", p: "/" },
                { n: "TTFB", v: 200, id: "v6-4", p: "https://evil.example/" },
                { n: "FCP", v: 900, id: "v6-5", p: "/", nav: "teleport" },
            ],
        });
        assert.equal(decision.kind, "record");
        if (decision.kind !== "record") return;
        assert.deepEqual(decision.payload, {
            visitor_id: VISITOR,
            device: "mobile",
            connection: "3g",
            user_agent: ANDROID,
            metrics: [
                { name: "LCP", value: 2100, id: "v6-1", path: "/product/x", nav: "navigate", target: "img" },
                { name: "FCP", value: 900, id: "v6-5", path: "/" },
            ],
        });
    });

    it("drops bots, automation, prefetches and empty batches", () => {
        const ok = { k: "v", m: [{ n: "LCP", v: 1, id: "a", p: "/" }] };
        assert.deepEqual(build(ok, { "user-agent": "Googlebot/2.1" }), { kind: "drop", reason: "bot" });
        assert.deepEqual(build({ ...ok, wd: true }), { kind: "drop", reason: "automation" });
        assert.deepEqual(build(ok, { "sec-purpose": "prefetch" }), { kind: "drop", reason: "prefetch" });
        assert.deepEqual(build({ k: "v", m: [] }), { kind: "drop", reason: "invalid" });
        assert.deepEqual(build({ k: "v" }), { kind: "drop", reason: "invalid" });
    });

    it("caps a batch at 20 metrics", () => {
        const m = Array.from({ length: 30 }, (_, i) => ({ n: "LCP", v: 1, id: `m${i}`, p: "/" }));
        const decision = build({ k: "v", m });
        assert.equal(decision.kind === "record" ? decision.payload.metrics.length : 0, 20);
    });
});
