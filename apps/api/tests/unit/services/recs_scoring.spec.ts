import { test } from "@japa/runner";

import { effectiveSold, rankBasis, rankProducts, type RankInput, shopTier } from "#services/recs/popularity";
import { honestDiscount, MIN_HONEST_DISCOUNT, PRICE_CAUSE, type PriceChange } from "#services/recs/reference_price";

const DAY = 86_400_000;
const NOW = new Date("2026-12-01T12:00:00Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * DAY);
const row = (days: number, regular: number, effective: number, cause: number = PRICE_CAUSE.edit): PriceChange => ({
    changedAt: daysAgo(days),
    regular,
    effective,
    cause,
});

test.group("Recs — honest discount (PR-10)", () => {
    test("a discount is measured against the lowest price in the 30 days before it began", ({ assert }) => {
        const result = honestDiscount({
            history: [row(100, 1_000, 1_000, PRICE_CAUSE.seed), row(20, 1_000, 900), row(15, 1_000, 1_000), row(5, 1_000, 800)],
            price: 800,
            regular: 1_000,
        });
        /** A 20% "sale" off 1,000 is only 11% off the 900 the product cost 15 days earlier. */
        assert.equal(result.refPrice, 900);
        assert.closeTo(result.discount, 1 - 800 / 900, 1e-9);
        assert.deepEqual(result.startedAt, daysAgo(5));
        assert.isFalse(result.regularRaised);
        assert.isTrue(result.qualifies);
    });

    test("a regular price raised just before the discount drops the product", ({ assert }) => {
        const result = honestDiscount({
            history: [row(100, 1_000, 1_000, PRICE_CAUSE.seed), row(10, 1_500, 1_500), row(2, 1_500, 1_000)],
            price: 1_000,
            regular: 1_500,
        });
        assert.isTrue(result.regularRaised);
        assert.equal(result.discount, 0, "1,000 is no cheaper than the 1,000 of 10 days before");
        assert.isFalse(result.qualifies);
    });

    test("raising the regular price in the same edit as the sale is caught too", ({ assert }) => {
        const result = honestDiscount({
            history: [row(100, 1_000, 1_000, PRICE_CAUSE.seed), row(3, 2_000, 1_200)],
            price: 1_200,
            regular: 2_000,
        });
        assert.isTrue(result.regularRaised);
        assert.isFalse(result.qualifies);
    });

    test("a discount running since before the seed is measured against the seed's regular price", ({ assert }) => {
        const result = honestDiscount({ history: [row(10, 1_000, 700, PRICE_CAUSE.seed)], price: 700, regular: 1_000 });
        assert.isNull(result.startedAt);
        assert.equal(result.refPrice, 1_000);
        assert.closeTo(result.discount, 0.3, 1e-9);
        assert.isTrue(result.qualifies);
    });

    test("a known deal start wins over the history, and a start before the seed is unknown", ({ assert }) => {
        const history = [
            row(60, 1_000, 1_000, PRICE_CAUSE.seed),
            row(40, 1_000, 950),
            row(35, 1_000, 1_000),
            row(1, 1_000, 900, PRICE_CAUSE.deal),
        ];
        const known = honestDiscount({ history, price: 900, regular: 1_000, knownStart: daysAgo(1) });
        /** The 950 of 40 days ago is outside the 30-day window before the deal started. */
        assert.equal(known.refPrice, 1_000);
        const beforeSeed = honestDiscount({
            history: [row(5, 1_000, 900, PRICE_CAUSE.seed)],
            price: 900,
            regular: 1_000,
            knownStart: daysAgo(9),
        });
        assert.isNull(beforeSeed.startedAt);
        assert.equal(beforeSeed.refPrice, 1_000);
    });

    test("a product created after the seed, already discounted, is never a deal off its claimed regular price", ({
        assert,
    }) => {
        const insert = [row(3, 2_000, 1_000, PRICE_CAUSE.edit)];
        const fromHistory = honestDiscount({ history: insert, price: 1_000, regular: 2_000 });
        assert.deepEqual(fromHistory.startedAt, daysAgo(3));
        assert.equal(fromHistory.refPrice, 1_000);
        assert.equal(fromHistory.discount, 0);
        assert.isFalse(fromHistory.qualifies);

        const withKnownStart = honestDiscount({ history: insert, price: 1_000, regular: 2_000, knownStart: daysAgo(3) });
        assert.equal(withKnownStart.refPrice, 1_000);
        assert.isFalse(withKnownStart.qualifies);

        /** The same product, sold at 2,000 for a while first, is an honest deal once the sale begins. */
        const later = honestDiscount({
            history: [row(20, 2_000, 2_000), row(3, 2_000, 1_000)],
            price: 1_000,
            regular: 2_000,
        });
        assert.equal(later.refPrice, 2_000);
        assert.isTrue(later.qualifies);
    });

    test("not discounted, no history, or under 5% is not a deal", ({ assert }) => {
        assert.isFalse(honestDiscount({ history: [row(10, 1_000, 1_000, 0)], price: 1_000, regular: 1_000 }).qualifies);
        assert.isFalse(honestDiscount({ history: [], price: 900, regular: 1_000 }).qualifies);
        const small = honestDiscount({ history: [row(50, 1_000, 1_000, 0), row(1, 1_000, 970)], price: 970, regular: 1_000 });
        assert.isBelow(small.discount, MIN_HONEST_DISCOUNT);
        assert.isFalse(small.qualifies);
    });
});

const input = (productId: number, overrides: Partial<RankInput> = {}): RankInput => ({
    productId,
    sold: 0,
    buyers: 0,
    pop: 0,
    reviewCount: 0,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
});

test.group("Recs — best-seller rank (D11)", () => {
    test("sales basis: units sold first, but only for items two or more people bought", ({ assert }) => {
        const products = [
            input(1, { sold: 9, buyers: 1, pop: 1 }),
            input(2, { sold: 4, buyers: 3, pop: 0 }),
            input(3, { sold: 6, buyers: 2, pop: 0 }),
            input(4, { pop: 50 }),
        ];
        /** Product 1's nine units came from one buyer: it ranks by engagement, behind the real sellers. */
        assert.deepEqual(rankProducts(products, "sales"), [3, 2, 4, 1]);
        assert.equal(effectiveSold(products[0]!), 0);
    });

    test("engagement basis ignores sales; ties fall to reviews, then the newest, then the id", ({ assert }) => {
        const products = [
            input(5, { sold: 100, buyers: 10, pop: 1 }),
            input(6, { pop: 3 }),
            input(7, { pop: 1, reviewCount: 4 }),
            input(8, { pop: 1, reviewCount: 4, createdAt: new Date("2026-06-01T00:00:00Z") }),
            input(9),
            input(10),
        ];
        assert.deepEqual(rankProducts(products, "engagement"), [6, 8, 7, 5, 9, 10]);
    });

    test("the best-seller bar: 20 qualifying orders and 4 listed items with 2+ buyers", ({ assert }) => {
        assert.equal(rankBasis(20, 4), "sales");
        assert.equal(rankBasis(19, 10), "engagement");
        assert.equal(rankBasis(500, 3), "engagement");
    });

    test("tiers follow product views and the sellable catalog", ({ assert }) => {
        assert.equal(shopTier(999, 500), 0);
        assert.equal(shopTier(5_000, 29), 0);
        assert.equal(shopTier(5_000, 30), 1);
        assert.equal(shopTier(10_000, 30), 2);
        assert.equal(shopTier(250_001, 30), 3);
        assert.equal(shopTier(10, 20_001), 3);
    });
});
