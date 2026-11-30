import { test } from "@japa/runner";

import {
    bandFor,
    combine,
    type DomainInput,
    errorRateScore,
    type HealthSignal,
    jobsScore,
    recencyScore,
    scoreActivity,
    scoreDomains,
    scoreErrors,
    scoreLimits,
    trendScore,
    usageScore,
} from "#services/platform/health_score";

const NOW = new Date("2026-11-28T12:00:00Z");
const DAY = 86_400_000;
const ago = (days: number) => new Date(NOW.getTime() - days * DAY);
const ahead = (days: number) => new Date(NOW.getTime() + days * DAY + 3_600_000);

function domain(overrides: Partial<DomainInput> = {}): DomainInput {
    return {
        domain: "shop.example.com",
        isPrimary: false,
        dnsStatus: "ok",
        tlsStatus: "active",
        createdAt: ago(30),
        certExpiresAt: ahead(60),
        ...overrides,
    };
}

function signal(key: HealthSignal["key"], score: number | null, weight: number, flags: string[] = []): HealthSignal {
    return { key, score, weight, inputs: {}, flags };
}

test.group("health score — thresholds", () => {
    test("band for {score} is {band}")
        .with([
            { score: 100, band: "healthy" },
            { score: 75, band: "healthy" },
            { score: 74, band: "warning" },
            { score: 50, band: "warning" },
            { score: 49, band: "critical" },
            { score: 0, band: "critical" },
            { score: null, band: "unknown" },
        ])
        .run(({ assert }, row) => assert.equal(bandFor(row.score), row.band));

    test("recency after {days} days = {expected}")
        .with([
            { days: 0, expected: 100 },
            { days: 3, expected: 100 },
            { days: 4, expected: 80 },
            { days: 7, expected: 80 },
            { days: 8, expected: 55 },
            { days: 14, expected: 55 },
            { days: 15, expected: 25 },
            { days: 30, expected: 25 },
            { days: 31, expected: 0 },
            { days: null, expected: 0 },
        ])
        .run(({ assert }, row) => assert.equal(recencyScore(row.days), row.expected));

    test("trend o14={o14} baseline={b} → {expected}")
        .with([
            { o14: 0, b: 2.9, expected: 45 },
            { o14: 1, b: 2.9, expected: 75 },
            { o14: 8, b: 10, expected: 100 },
            { o14: 7, b: 10, expected: 70 },
            { o14: 5, b: 10, expected: 70 },
            { o14: 4, b: 10, expected: 40 },
            { o14: 2.5, b: 10, expected: 40 },
            { o14: 2, b: 10, expected: 10 },
        ])
        .run(({ assert }, row) => assert.equal(trendScore(row.o14, row.b).score, row.expected));

    test("error rate {rate} → {expected}")
        .with([
            { rate: 0, expected: 100 },
            { rate: 0.005, expected: 100 },
            { rate: 0.0051, expected: 75 },
            { rate: 0.02, expected: 75 },
            { rate: 0.021, expected: 40 },
            { rate: 0.05, expected: 40 },
            { rate: 0.051, expected: 0 },
        ])
        .run(({ assert }, row) => assert.equal(errorRateScore(row.rate), row.expected));

    test("weighted job failures {f} → {expected}")
        .with([
            { f: 0, expected: 100 },
            { f: 0.5, expected: 70 },
            { f: 1, expected: 70 },
            { f: 1.5, expected: 40 },
            { f: 3, expected: 40 },
            { f: 3.5, expected: 10 },
        ])
        .run(({ assert }, row) => assert.equal(jobsScore(row.f), row.expected));

    test("cap usage {ratio} → {expected}")
        .with([
            { ratio: 0.79, expected: 100 },
            { ratio: 0.8, expected: 70 },
            { ratio: 0.89, expected: 70 },
            { ratio: 0.9, expected: 40 },
            { ratio: 0.99, expected: 40 },
            { ratio: 1, expected: 10 },
            { ratio: 3, expected: 10 },
        ])
        .run(({ assert }, row) => assert.equal(usageScore(row.ratio), row.expected));
});

test.group("health score — domains & SSL", () => {
    test("no custom domains scores 100", ({ assert }) => {
        assert.equal(scoreDomains([], NOW).score, 100);
    });

    test("{name} → {expected}")
        .with([
            { name: "healthy", d: {}, expected: 100, flags: [] },
            { name: "dns mismatch", d: { dnsStatus: "mismatch" }, expected: 50, flags: ["dns_misconfigured"] },
            { name: "dns nxdomain", d: { dnsStatus: "nxdomain" }, expected: 50, flags: ["dns_misconfigured"] },
            { name: "dns error", d: { dnsStatus: "error" }, expected: 80, flags: [] },
            { name: "tls failed", d: { tlsStatus: "failed" }, expected: 40, flags: [] },
            { name: "pending 3 days", d: { tlsStatus: "pending", certExpiresAt: null }, expected: 70, flags: [] },
            {
                name: "pending 1 day",
                d: { tlsStatus: "pending", certExpiresAt: null, createdAt: ago(1) },
                expected: 100,
                flags: [],
            },
            { name: "cert in 7d", d: { certExpiresAt: ahead(7) }, expected: 50, flags: ["cert_expiring"] },
            { name: "cert in 8d", d: { certExpiresAt: ahead(8) }, expected: 80, flags: ["cert_expiring"] },
            { name: "cert in 21d", d: { certExpiresAt: ahead(21) }, expected: 80, flags: ["cert_expiring"] },
            { name: "cert in 22d", d: { certExpiresAt: ahead(22) }, expected: 100, flags: [] },
            { name: "cert expired", d: { certExpiresAt: ago(1) }, expected: 0, flags: ["cert_expired"] },
            {
                name: "everything broken floors at 0",
                d: { dnsStatus: "mismatch", tlsStatus: "failed" },
                expected: 0,
                flags: ["dns_misconfigured"],
            },
        ])
        .run(({ assert }, row) => {
            const result = scoreDomains([domain({ createdAt: ago(3), ...row.d })], NOW);
            assert.equal(result.score, row.expected);
            assert.sameMembers(result.flags, row.flags);
        });

    test("the signal is the worst domain and a broken primary custom domain flags primary_domain_down", ({ assert }) => {
        const result = scoreDomains([domain(), domain({ domain: "b.example.com", isPrimary: true, tlsStatus: "failed" })], NOW);
        assert.equal(result.score, 40);
        assert.include(result.flags, "primary_domain_down");
        assert.equal(result.inputs.worst_domain, "b.example.com");
    });
});

test.group("health score — activity", () => {
    const base = {
        shopCreatedAt: ago(90),
        lastAdminActivityAt: ago(1),
        orders14d: 10,
        ordersBaselineWindow: 30,
        adminLogins14d: 3,
    };

    test("shops under 14 days old are unavailable (new_shop)", ({ assert }) => {
        const result = scoreActivity({ ...base, shopCreatedAt: ago(13) }, NOW);
        assert.isNull(result.score);
        assert.equal(result.unavailable_reason, "new_shop");
        assert.isNotNull(scoreActivity({ ...base, shopCreatedAt: ago(14) }, NOW).score);
    });

    test("0.5 recency + 0.5 trend", ({ assert }) => {
        assert.equal(scoreActivity(base, NOW).score, 100);
        assert.equal(
            scoreActivity({ ...base, lastAdminActivityAt: ago(10), orders14d: 6 }, NOW).score,
            Math.round(0.5 * 55 + 0.5 * 70),
        );
    });

    test("going_quiet when the orders ratio drops under 0.5 or the admin is away > 14 days", ({ assert }) => {
        assert.notInclude(scoreActivity(base, NOW).flags, "going_quiet");
        assert.include(scoreActivity({ ...base, orders14d: 4 }, NOW).flags, "going_quiet");
        assert.include(scoreActivity({ ...base, lastAdminActivityAt: ago(15) }, NOW).flags, "going_quiet");
        assert.include(scoreActivity({ ...base, lastAdminActivityAt: null }, NOW).flags, "going_quiet");
        assert.notInclude(scoreActivity({ ...base, orders14d: 0, ordersBaselineWindow: 6 }, NOW).flags, "going_quiet");
    });
});

test.group("health score — errors & jobs", () => {
    test("under 50 requests only the jobs part counts", ({ assert }) => {
        const result = scoreErrors({ requests: 49, errors5xx: 40, jobsFailed: 1, jobsPartial: 0 });
        assert.equal(result.score, 70);
        assert.equal(result.inputs.error_rate_unavailable, "low_traffic");
        assert.notInclude(result.flags, "error_spike");
    });

    test("0.6 error rate + 0.4 jobs, with the spike and failing flags", ({ assert }) => {
        assert.equal(scoreErrors({ requests: 1000, errors5xx: 5, jobsFailed: 0, jobsPartial: 0 }).score, 100);
        assert.equal(
            scoreErrors({ requests: 1000, errors5xx: 20, jobsFailed: 1, jobsPartial: 2 }).score,
            Math.round(0.6 * 75 + 0.4 * 40),
        );
        const spike = scoreErrors({ requests: 200, errors5xx: 20, jobsFailed: 2, jobsPartial: 0 });
        assert.includeMembers(spike.flags, ["error_spike", "jobs_failing"]);
        assert.notInclude(scoreErrors({ requests: 199, errors5xx: 40, jobsFailed: 0, jobsPartial: 0 }).flags, "error_spike");
    });
});

test.group("health score — plan limits", () => {
    const used = { max_products: 450, max_orders_per_month: 1000, max_storage_bytes: 10 };

    test("no caps scores 100; the worst present cap wins with near/over flags", ({ assert }) => {
        assert.equal(scoreLimits({}, used).score, 100);
        const result = scoreLimits({ max_products: 500, max_orders_per_month: 1000, max_storage_bytes: 50 }, used);
        assert.equal(result.score, 10);
        assert.sameMembers(result.flags, ["near_limit:products", "over_limit:orders_per_month"]);
        assert.equal(result.inputs.worst_limit, "orders_per_month");
        assert.equal(result.inputs.products_cap, 500);
    });

    test("a zero cap is over only once something is used", ({ assert }) => {
        assert.equal(scoreLimits({ max_storage_bytes: 0 }, { ...used, max_storage_bytes: 0 }).score, 100);
        assert.equal(scoreLimits({ max_storage_bytes: 0 }, used).score, 10);
    });
});

test.group("health score — combine", () => {
    test("weights renormalize over available signals", ({ assert }) => {
        const result = combine([
            signal("domains", 100, 25),
            signal("activity", null, 30),
            signal("errors", 40, 25),
            signal("limits", 100, 20),
        ]);
        assert.equal(result.score, Math.round((25 * 100 + 25 * 40 + 20 * 100) / 70));
        assert.equal(result.band, "healthy");
    });

    test("no available signal → null / unknown", ({ assert }) => {
        const result = combine([signal("activity", null, 30)]);
        assert.isNull(result.score);
        assert.equal(result.band, "unknown");
    });

    test("{flag} caps the score at 49")
        .with([{ flag: "primary_domain_down" }, { flag: "cert_expired" }, { flag: "error_spike" }])
        .run(({ assert }, row) => {
            const result = combine([signal("domains", 100, 25, [row.flag]), signal("limits", 100, 20)]);
            assert.equal(result.score, 49);
            assert.equal(result.band, "critical");
            assert.include(result.flags, row.flag);
        });

    test("non-critical flags don't cap", ({ assert }) => {
        assert.equal(combine([signal("activity", 90, 30, ["going_quiet"])]).score, 90);
    });
});
