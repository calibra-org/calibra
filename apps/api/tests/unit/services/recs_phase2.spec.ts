import { test } from "@japa/runner";

import type { EvalReport, StrategyMetrics } from "#services/recs/eval";
import { decideGates, gatesDue, GATE_MIN_GAIN } from "#services/recs/gates";
import {
    brandAffinity,
    calibratedPick,
    complementScores,
    median,
    mergeAlternately,
    percentile,
    priceBandPlan,
    rankShortcuts,
    roundUpTwoSignificant,
    sumRankNormalized,
} from "#services/recs/personal_phase2";
import { storableTerm } from "#services/recs/search_terms";
import { TREND_MIN_VISITORS, trendScore, trendWindows } from "#services/recs/trending";

const NOW = new Date("2026-12-04T12:00:00Z");

test.group("Recs Phase 2 — price band (W7)", () => {
    test("rounds up to two significant digits", ({ assert }) => {
        assert.equal(roundUpTwoSignificant(12_345), 13_000);
        assert.equal(roundUpTwoSignificant(13_000), 13_000);
        assert.equal(roundUpTwoSignificant(1_001), 1_100);
        assert.equal(roundUpTwoSignificant(980), 980);
        assert.equal(roundUpTwoSignificant(7), 7);
        assert.equal(roundUpTwoSignificant(0), 0);
    });

    test("nearest-rank percentiles and the lower median", ({ assert }) => {
        const sorted = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
        assert.equal(percentile(sorted, 0.1), 1);
        assert.equal(percentile(sorted, 0.9), 9);
        assert.equal(median(sorted), 5);
        assert.equal(median([3]), 3);
    });

    test("the median, rounded up where the shopper reads it; every counted product is at or under it", ({ assert }) => {
        const prices = [
            150_000, 220_000, 310_000, 480_000, 520_000, 645_000, 780_000, 900_000, 1_200_000, 1_600_000, 2_400_000, 3_100_000,
        ];
        assert.deepEqual(priceBandPlan(prices, { threshold: null, enabled: true }, 10), { threshold: 650_000, under: 6 });
        assert.deepEqual(priceBandPlan(prices, { threshold: 995_000, enabled: true }, 10), { threshold: 1_000_000, under: 8 });
        assert.deepEqual(
            priceBandPlan(prices, { threshold: null, enabled: true }, 1),
            { threshold: 650_000, under: 6 },
            "in Rial the rounding happens on Rial",
        );
    });

    test("no band: switched off, a narrow spread, too few products under the threshold", ({ assert }) => {
        const prices = [100, 200, 300, 400, 500, 600, 700, 800, 900, 1_000];
        assert.isNull(priceBandPlan(prices, { threshold: null, enabled: false }, 1));
        assert.isNull(priceBandPlan([100, 110, 120, 130, 140, 150, 160, 170], { threshold: null, enabled: true }, 1));
        assert.isNull(priceBandPlan(prices, { threshold: 250, enabled: true }, 1), "3 under 300 is under the 6-product floor");
        assert.isNull(priceBandPlan([100, 1_000, 2_000], { threshold: null, enabled: true }, 1));
    });
});

test.group("Recs Phase 2 — merges (W10, W11, W13)", () => {
    test("alternate merge keeps each id once", ({ assert }) => {
        assert.deepEqual(
            mergeAlternately([
                [1, 2, 3],
                [4, 2, 5, 6],
            ]),
            [1, 4, 2, 3, 5, 6],
        );
        assert.deepEqual(mergeAlternately([]), []);
    });

    test("rank-normalized sum: agreement across sources wins", ({ assert }) => {
        const scored = sumRankNormalized([
            [1, 2, 3],
            [3, 4],
        ]);
        assert.equal(scored[0]!.id, 3);
        assert.deepEqual(
            scored.map((entry) => entry.id),
            [3, 1, 2, 4],
        );
    });

    test("calibration follows the profile's category mix, then keeps the score order", ({ assert }) => {
        const scored = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((id) => ({ id, score: 11 - id }));
        const categoryOf = (id: number) => (id <= 8 ? 100 : 200);
        const picked = calibratedPick(
            scored,
            categoryOf,
            new Map([
                [100, 0.7],
                [200, 0.3],
            ]),
            5,
        );
        assert.deepEqual(picked, [1, 2, 3, 4, 9], "70/30 of 5 slots: four shoes, one bag (the lesser interest survives)");
        const unknown = calibratedPick(scored, () => null, new Map(), 3);
        assert.deepEqual(unknown, [1, 2, 3], "no profile: plain score order");
    });

    test("complements: summed over the purchase, the purchase itself never scores", ({ assert }) => {
        const lists = new Map([
            [1, [2, 5, 6]],
            [2, [1, 6, 7]],
        ]);
        const scored = complementScores([1, 2], lists);
        assert.deepEqual(
            scored.map((entry) => entry.id),
            [6, 5, 7],
        );
    });
});

test.group("Recs Phase 2 — shortcuts (W19)", () => {
    test("brand affinity counts distinct viewed products and intent", ({ assert }) => {
        const brands = new Map([
            [1, [10]],
            [2, [10]],
            [3, [20]],
        ]);
        const share = new Map([
            [10, 0.5],
            [20, 0.5],
        ]);
        const affinity = brandAffinity(
            [
                { productId: 1, kind: "view", at: NOW },
                { productId: 2, kind: "view", at: NOW },
                { productId: 3, kind: "cart", at: null },
            ],
            brands,
            share,
            NOW,
        );
        assert.equal(affinity.get(10)!.evidence, 2);
        assert.equal(affinity.get(20)!.evidence, 2, "a cart counts as two");
    });

    test("chips need D ≥ 2 and 4 products behind them; 2 of each kind, by affinity", ({ assert }) => {
        const categoryAffinity = new Map([
            [11, { a: 0.4, evidence: 2, eligible: true }],
            [12, { a: 0.6, evidence: 3, eligible: true }],
            [13, { a: 0.9, evidence: 1, eligible: false }],
            [14, { a: 0.5, evidence: 2, eligible: true }],
            [15, { a: 0.8, evidence: 4, eligible: true }],
        ]);
        const brandAffinities = new Map([
            [7, { b: 0.3, evidence: 2 }],
            [8, { b: 0.2, evidence: 1 }],
        ]);
        const picked = rankShortcuts(
            [
                { id: 11, items: 5 },
                { id: 12, items: 9 },
                { id: 13, items: 9 },
                { id: 14, items: 4 },
                { id: 15, items: 3 },
            ],
            categoryAffinity,
            [
                { id: 7, items: 4 },
                { id: 8, items: 10 },
            ],
            brandAffinities,
        );
        assert.deepEqual(picked, { categories: [12, 14], brands: [7] });
    });
});

test.group("Recs Phase 2 — trending (W16)", () => {
    test("the trend score: gated on distinct visitors, rising beats steady, smoothed by α", ({ assert }) => {
        const windows = trendWindows(0);
        assert.deepEqual(windows, { shortHours: 72, longHours: 672 });
        assert.deepEqual(trendWindows(2), { shortHours: 24, longHours: 168 });
        assert.equal(trendScore({ short: 50, long: 50, visitors: TREND_MIN_VISITORS - 1 }, windows), 0);
        const rising = trendScore({ short: 9, long: 9, visitors: 3 }, windows);
        const steady = trendScore({ short: 9, long: 84, visitors: 9 }, windows);
        assert.isAbove(rising, steady);
        assert.isAbove(
            trendScore({ short: 20, long: 20, visitors: 5 }, windows),
            trendScore({ short: 3, long: 3, visitors: 3 }, windows),
        );
    });
});

test.group("Recs Phase 2 — search terms (W14)", () => {
    test("only storable terms: folded, no phone numbers, emails or long strings", ({ assert }) => {
        assert.equal(storableTerm("  كفش   ورزشي "), "کفش ورزشی");
        assert.equal(storableTerm("Galaxy A17"), "galaxy a17");
        assert.isNull(storableTerm("۰۹۱۲۱۲۳۴۵۶۷"));
        assert.isNull(storableTerm("کد ملی 0012345678"));
        assert.isNull(storableTerm("me@example.com"));
        assert.isNull(storableTerm("a"));
        assert.isNull(storableTerm("x".repeat(65)));
        assert.equal(storableTerm("آیفون ۱۵ پرو"), "آیفون 15 پرو");
    });
});

function metrics(strategy: string, ndcg: number, events = 300): StrategyMetrics {
    const interval = { value: ndcg, low: ndcg, high: ndcg };
    return {
        strategy: strategy as StrategyMetrics["strategy"],
        events,
        belowMinimum: events < 200,
        hr: interval,
        ndcg: interval,
        coverage: 0,
        popularityBias: 0,
        diversity: 0,
        ownShare: 0,
    };
}

function report(results: StrategyMetrics[]): EvalReport {
    return {
        split: NOW.toISOString(),
        horizonDays: 7,
        catalog: { products: 0, showable: 0 },
        train: { visits: 0, orders: 0, pairs: { co_view: 0, co_cart: 0, co_buy: 0 } },
        tasks: [{ task: "next_7_days", results }],
    };
}

test.group("Recs Phase 2 — the harness gate (W10, W11)", () => {
    test("open only with a 5% NDCG gain over the better of W6 and W9, on 200+ events", ({ assert }) => {
        const gates = decideGates(
            report([
                metrics("category_picks", 0.1),
                metrics("hybrid_k20", 0.2),
                metrics("popular_in_categories", 0.2 * (1 + GATE_MIN_GAIN) + 0.001),
                metrics("picked", 0.205),
            ]),
            NOW,
        );
        assert.isTrue(gates.popular_in_categories!.open);
        assert.equal(gates.popular_in_categories!.reason, "gain");
        assert.isFalse(gates.picked_for_you!.open);
        assert.equal(gates.picked_for_you!.reason, "no_gain");

        const thin = decideGates(report([metrics("hybrid_k20", 0.01, 50), metrics("picked", 0.5, 50)]), NOW);
        assert.equal(thin.picked_for_you!.reason, "too_few_events");
        assert.isFalse(thin.picked_for_you!.open);
        assert.isNull(thin.popular_in_categories, "not evaluated: closed");
    });

    test("re-evaluated weekly", ({ assert }) => {
        assert.isTrue(gatesDue({ evaluated_at: null, popular_in_categories: null, picked_for_you: null }, NOW));
        const recent = new Date(NOW.getTime() - 3 * 86_400_000).toISOString();
        assert.isFalse(gatesDue({ evaluated_at: recent, popular_in_categories: null, picked_for_you: null }, NOW));
        const old = new Date(NOW.getTime() - 8 * 86_400_000).toISOString();
        assert.isTrue(gatesDue({ evaluated_at: old, popular_in_categories: null, picked_for_you: null }, NOW));
    });
});
