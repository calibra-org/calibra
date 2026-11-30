import { test } from "@japa/runner";

import {
    FULL_SAMPLING_MAX_PAGEVIEWS,
    keepSample,
    pageTypeOf,
    rateVital,
    REDUCED_SAMPLE_RATE,
    VITAL_THRESHOLDS,
    vitalsSampleRate,
} from "#services/audience/vitals";
import { sampleDraw } from "#services/audience/vitals_ingest";
import { corePoorShare, previousRange, rawFloor, roundVital, type VitalCell } from "#services/audience/vitals_report";

test.group("Web Vitals rules", () => {
    test("{metric} {value} rates {rating} (inclusive good bound, exclusive poor bound)")
        .with([
            { metric: "LCP", value: 2500, rating: "good" },
            { metric: "LCP", value: 2501, rating: "ni" },
            { metric: "LCP", value: 4000, rating: "ni" },
            { metric: "LCP", value: 4001, rating: "poor" },
            { metric: "INP", value: 200, rating: "good" },
            { metric: "INP", value: 500, rating: "ni" },
            { metric: "INP", value: 501, rating: "poor" },
            { metric: "CLS", value: 0.1, rating: "good" },
            { metric: "CLS", value: 0.11, rating: "ni" },
            { metric: "CLS", value: 0.26, rating: "poor" },
            { metric: "FCP", value: 1800, rating: "good" },
            { metric: "TTFB", value: 1801, rating: "poor" },
        ] as const)
        .run(({ assert }, row) => {
            assert.equal(rateVital(row.metric, row.value), row.rating);
        });

    test("thresholds match web-vitals' published bands", ({ assert }) => {
        assert.deepEqual(
            Object.values(VITAL_THRESHOLDS).map((t) => [t.metric, t.good, t.poor]),
            [
                ["LCP", 2500, 4000],
                ["INP", 200, 500],
                ["CLS", 0.1, 0.25],
                ["FCP", 1800, 3000],
                ["TTFB", 800, 1800],
            ],
        );
    });

    test("{path} is a {type} page")
        .with([
            { path: "/", type: "home" },
            { path: "/product/gooshi", type: "product" },
            { path: "/products", type: "listing" },
            { path: "/category/mobile", type: "listing" },
            { path: "/collections/yalda", type: "listing" },
            { path: "/deals", type: "listing" },
            { path: "/search", type: "search" },
            { path: "/cart", type: "cart" },
            { path: "/checkout/success", type: "checkout" },
            { path: "/account/orders/:id", type: "account" },
            { path: "/login", type: "account" },
            { path: "/about", type: "other" },
        ])
        .run(({ assert }, row) => {
            assert.equal(pageTypeOf(row.path), row.type);
        });

    test("sampling is full below 10k pageviews a day and a quarter at or above", ({ assert }) => {
        assert.equal(vitalsSampleRate(0), 1);
        assert.equal(vitalsSampleRate(FULL_SAMPLING_MAX_PAGEVIEWS - 1), 1);
        assert.equal(vitalsSampleRate(FULL_SAMPLING_MAX_PAGEVIEWS), REDUCED_SAMPLE_RATE);
    });

    test("keepSample keeps the bottom share of draws", ({ assert }) => {
        assert.isTrue(keepSample(0xffff_ffff, 1));
        assert.isTrue(keepSample(0, 0.25));
        assert.isTrue(keepSample(0x3fff_ffff, 0.25));
        assert.isFalse(keepSample(0x4000_0000, 0.25));
    });

    test("the draw is stable per visitor and day and spreads near the rate", ({ assert }) => {
        assert.equal(sampleDraw("abc", "2026-11-30"), sampleDraw("abc", "2026-11-30"));
        assert.notEqual(sampleDraw("abc", "2026-11-30"), sampleDraw("abc", "2026-12-01"));
        let kept = 0;
        for (let i = 0; i < 4000; i++) if (keepSample(sampleDraw(`visitor-${i}`, "2026-11-30"), 0.25)) kept++;
        assert.isAbove(kept, 850);
        assert.isBelow(kept, 1150);
    });
});

test.group("Web Vitals report helpers", () => {
    test("roundVital keeps 3 decimals for CLS and whole milliseconds otherwise", ({ assert }) => {
        assert.equal(roundVital("CLS", 0.123456), 0.123);
        assert.equal(roundVital("LCP", 1840.6), 1841);
    });

    test("previousRange is the equally long window just before", ({ assert }) => {
        assert.deepEqual(previousRange({ from: "2026-11-24", to: "2026-11-30" }), { from: "2026-11-17", to: "2026-11-23" });
        assert.deepEqual(previousRange({ from: "2026-11-30", to: "2026-11-30" }), { from: "2026-11-29", to: "2026-11-29" });
    });

    test("rawFloor is the oldest Tehran day of the 30-day raw window", ({ assert }) => {
        assert.equal(rawFloor(new Date("2026-11-30T09:00:00Z")), "2026-11-01");
    });

    test("corePoorShare counts only LCP, INP and CLS", ({ assert }) => {
        const cell = (metric: VitalCell["metric"], samples: number, poor: number): VitalCell => ({
            metric,
            p75: 1,
            rating: "good",
            samples,
            good: samples - poor,
            ni: 0,
            poor,
        });
        assert.equal(corePoorShare([cell("LCP", 4, 1), cell("INP", 4, 1), cell("CLS", 2, 0), cell("TTFB", 10, 10)]), 0.2);
        assert.equal(corePoorShare([]), 0);
    });
});
