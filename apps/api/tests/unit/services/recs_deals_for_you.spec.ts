import { test } from "@japa/runner";

import {
    diversitySimilarity,
    endsSoon,
    MIN_RELEVANT,
    percentileRanks,
    type PoolItem,
    rankDealsForYou,
    type DealsForYouInput,
} from "#services/recs/deals_for_you";
import { erfc, readExperiment, sampleRatioP } from "#services/recs/experiment";
import {
    type CategoryFacts,
    categoryAffinity,
    productAffinity,
    seedWeight,
    visitorHasEvidence,
} from "#services/recs/profile";

const NOW = new Date("2026-12-04T12:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);
const daysAgo = (d: number) => hoursAgo(d * 24);

function item(id: number, overrides: Partial<PoolItem> = {}): PoolItem {
    return {
        id,
        categories: [10],
        brandId: null,
        price: 100_000 + id * 37_000,
        discount: 0.2,
        qualifies: true,
        startedAt: null,
        endsAt: null,
        capLeft: null,
        pop: id,
        ...overrides,
    };
}

function input(overrides: Partial<DealsForYouInput> = {}): DealsForYouInput {
    return {
        pool: [],
        curated: true,
        viewedAt: new Map(),
        priceAtView: new Map(),
        affinity: new Map(),
        parents: new Map([
            [10, 1],
            [11, 1],
            [12, 2],
            [1, null],
            [2, null],
        ]),
        excluded: new Set(),
        shownByRecent: new Set(),
        count: 8,
        now: NOW,
        ...overrides,
    };
}

const aff = (ids: number[], score = 1, categoryId = 10) => new Map(ids.map((id) => [id, { score, categoryId }]));

test.group("Recs — the visitor profile (§4.7)", () => {
    test("seed weights decay by their half-life; a cart line counts as fresh", ({ assert }) => {
        assert.equal(seedWeight({ productId: 1, kind: "view", at: NOW }, NOW), 1);
        assert.closeTo(seedWeight({ productId: 1, kind: "view", at: daysAgo(7) }, NOW), 0.5, 1e-9);
        assert.equal(seedWeight({ productId: 1, kind: "cart", at: null }, NOW), 3);
        assert.closeTo(seedWeight({ productId: 1, kind: "purchase", at: daysAgo(60) }, NOW), 2.5, 1e-9);
    });

    const facts: CategoryFacts = {
        parents: new Map([
            [1, null],
            [10, 1],
            [11, 1],
            [2, null],
            [20, 2],
        ]),
        ownSellable: new Map([
            [1, 2],
            [10, 20],
            [11, 20],
            [2, 30],
            [20, 3],
        ]),
        productShare: new Map([
            [1, 0.5],
            [10, 0.25],
            [11, 0.25],
            [2, 0.5],
            [20, 0.05],
        ]),
        viewShare: null,
    };

    test("one curiosity view never makes a category eligible; two distinct products do", ({ assert }) => {
        const cats = new Map([
            [101, [10]],
            [102, [10]],
            [201, [20]],
        ]);
        const one = categoryAffinity([{ productId: 101, kind: "view", at: NOW }], cats, facts, NOW);
        assert.isFalse(one.get(10)!.eligible);
        const two = categoryAffinity(
            [
                { productId: 101, kind: "view", at: NOW },
                { productId: 102, kind: "view", at: NOW },
            ],
            cats,
            facts,
            NOW,
        );
        assert.isTrue(two.get(10)!.eligible);
        assert.equal(two.get(1)!.evidence, 2, "the parent sees both products");
        assert.isFalse(two.get(1)!.eligible, "the parent's own listing holds fewer than 8 products");
    });

    test("views and wishlist rows older than 30 days are never category evidence, only ranking weight", ({ assert }) => {
        const cats = new Map([
            [101, [10]],
            [102, [10]],
            [103, [10]],
        ]);
        const old = categoryAffinity(
            [
                { productId: 101, kind: "view", at: daysAgo(45) },
                { productId: 102, kind: "view", at: daysAgo(60) },
                { productId: 103, kind: "wishlist", at: daysAgo(90) },
            ],
            cats,
            facts,
            NOW,
        );
        assert.equal(old.get(10)!.evidence, 0);
        assert.isFalse(old.get(10)!.eligible);
        assert.isAbove(old.get(10)!.a, 0, "the decayed weights still rank");
        const mixed = categoryAffinity(
            [
                { productId: 101, kind: "view", at: daysAgo(2) },
                { productId: 102, kind: "view", at: daysAgo(40) },
            ],
            cats,
            facts,
            NOW,
        );
        assert.equal(mixed.get(10)!.evidence, 1);
        assert.isFalse(mixed.get(10)!.eligible);
    });

    test("the visitor gate: two distinct recent views, or one cart / wishlist / alert, in 30 days", ({ assert }) => {
        assert.isFalse(visitorHasEvidence([{ productId: 1, kind: "view", at: NOW }], NOW), "one curiosity click");
        assert.isFalse(
            visitorHasEvidence(
                [
                    { productId: 1, kind: "view", at: NOW },
                    { productId: 1, kind: "view", at: daysAgo(1) },
                ],
                NOW,
            ),
            "the same product twice",
        );
        assert.isTrue(
            visitorHasEvidence(
                [
                    { productId: 1, kind: "view", at: NOW },
                    { productId: 2, kind: "view", at: daysAgo(29) },
                ],
                NOW,
            ),
        );
        assert.isFalse(
            visitorHasEvidence(
                [
                    { productId: 1, kind: "view", at: NOW },
                    { productId: 2, kind: "view", at: daysAgo(31) },
                ],
                NOW,
            ),
            "an old view",
        );
        assert.isTrue(visitorHasEvidence([{ productId: 1, kind: "cart", at: null }], NOW));
        assert.isTrue(visitorHasEvidence([{ productId: 1, kind: "alert", at: daysAgo(10) }], NOW));
        assert.isFalse(visitorHasEvidence([{ productId: 1, kind: "wishlist", at: daysAgo(31) }], NOW));
        assert.isFalse(visitorHasEvidence([{ productId: 1, kind: "purchase", at: NOW }], NOW));
    });

    test("a cart line is strong evidence; a tiny listing is never eligible", ({ assert }) => {
        const cats = new Map([[201, [20]]]);
        const result = categoryAffinity([{ productId: 201, kind: "cart", at: null }], cats, facts, NOW);
        assert.equal(result.get(20)!.evidence, 2);
        assert.isFalse(result.get(20)!.eligible, "category 20 has only 3 sellable products in its listing");
        assert.isTrue(result.get(2)!.eligible);
    });

    test("ranking follows the biggest interest, not lift (revision 1's niche bias)", ({ assert }) => {
        const cats = new Map([
            [101, [10]],
            [102, [10]],
            [103, [10]],
            [111, [11]],
            [112, [11]],
        ]);
        const seeds = [101, 102, 103, 111, 112].map((productId) => ({ productId, kind: "view" as const, at: NOW }));
        const affinity = categoryAffinity(seeds, cats, facts, NOW);
        assert.isAbove(affinity.get(10)!.a, affinity.get(11)!.a);
        const best = productAffinity([10], affinity, facts.parents);
        assert.equal(best.categoryId, 10);
        assert.equal(best.score, 1);
        assert.isBelow(productAffinity([11], affinity, facts.parents).score, 1);
        assert.equal(productAffinity([20], affinity, facts.parents).score, 0, "no evidence, no relevance");
    });
});

test.group("Recs — Deals for you scoring (§4.8)", () => {
    test("percentile ranks share ties; a single value ranks 1", ({ assert }) => {
        assert.deepEqual(percentileRanks([5]), [1]);
        assert.deepEqual(percentileRanks([1, 2, 2, 3]), [0, 0.5, 0.5, 1]);
    });

    test("ends soon only on a real deadline within a day or a cap under 20%", ({ assert }) => {
        assert.isTrue(endsSoon({ endsAt: new Date(NOW.getTime() + 3_600_000), capLeft: null }, NOW));
        assert.isFalse(endsSoon({ endsAt: new Date(NOW.getTime() + 3 * 86_400_000), capLeft: null }, NOW));
        assert.isTrue(endsSoon({ endsAt: null, capLeft: 0.1 }, NOW));
        assert.isFalse(endsSoon({ endsAt: null, capLeft: null }, NOW));
    });

    test("diversity similarity: leaf 1, parent 0.5, brand or a near price 0.3", ({ assert }) => {
        const parents = input().parents;
        assert.equal(diversitySimilarity(item(1), item(2), parents), 1);
        assert.equal(diversitySimilarity(item(1, { categories: [10] }), item(2, { categories: [11], price: 9e9 }), parents), 0.5);
        assert.equal(
            diversitySimilarity(
                item(1, { categories: [10], brandId: 7 }),
                item(2, { categories: [12], brandId: 7, price: 9e9 }),
                parents,
            ),
            0.3,
        );
        assert.equal(diversitySimilarity(item(1, { categories: [10] }), item(2, { categories: [12], price: 9e9 }), parents), 0);
    });

    test("an item that got cheaper since the shopper viewed it comes first, with the badge reason", ({ assert }) => {
        const pool = [1, 2, 3, 4, 5, 6].map((id) => item(id));
        const result = rankDealsForYou(
            input({
                pool,
                viewedAt: new Map([[5, daysAgo(2)]]),
                priceAtView: new Map([[5, 9_999_999]]),
                affinity: aff([1, 2, 3, 4, 6]),
            }),
        );
        assert.equal(result.items[0]!.id, 5);
        assert.deepEqual(result.items[0]!.reasons, ["viewed", "price_drop"]);
        assert.isTrue(result.personal);
    });

    test("a discount that began after the view is a drop even without a known old price", ({ assert }) => {
        const pool = [item(1, { startedAt: daysAgo(1) }), item(2), item(3), item(4), item(5)];
        const result = rankDealsForYou(input({ pool, viewedAt: new Map([[1, daysAgo(3)]]), affinity: aff([2, 3, 4, 5]) }));
        assert.equal(result.items[0]!.id, 1);
        assert.include(result.items[0]!.reasons, "price_drop");
    });

    test("viewed during a deeper sale: a later, shallower discount is never 'cheaper than when you viewed it'", ({
        assert,
    }) => {
        const pool = [item(1, { price: 900, startedAt: daysAgo(1) }), item(2), item(3), item(4), item(5)];
        const result = rankDealsForYou(
            input({
                pool,
                viewedAt: new Map([[1, daysAgo(3)]]),
                priceAtView: new Map([[1, 800]]),
                affinity: aff([2, 3, 4, 5]),
            }),
        );
        const viewed = result.items.find((entry) => entry.id === 1)!;
        assert.notInclude(viewed.reasons, "price_drop");
        assert.deepEqual(viewed.reasons, ["viewed"]);
    });

    test("already-discounted seen items count at most twice, and not when 'recently viewed' shows them", ({ assert }) => {
        const pool = [1, 2, 3, 4, 5].map((id) => item(id, { categories: [12] }));
        const viewedAt = new Map([
            [1, hoursAgo(1)],
            [2, hoursAgo(2)],
            [3, hoursAgo(3)],
        ]);
        const result = rankDealsForYou(input({ pool, viewedAt, count: 5 }));
        assert.equal(result.relevant, 2);
        assert.isFalse(result.personal, "two relevant items are below the personal title's floor");
        const shown = rankDealsForYou(input({ pool, viewedAt, count: 5, shownByRecent: new Set([1, 2]) }));
        assert.deepEqual(
            shown.items.filter((entry) => entry.relevant).map((entry) => entry.id),
            [3],
        );
    });

    test(`the personal title needs ${MIN_RELEVANT} relevant items; the list always fills the band`, ({ assert }) => {
        const pool = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((id) => item(id, { categories: [id < 4 ? 10 : 12] }));
        const few = rankDealsForYou(input({ pool, affinity: aff([1, 2, 3]) }));
        assert.isFalse(few.personal);
        assert.lengthOf(few.items, 8);
        const enough = rankDealsForYou(input({ pool, affinity: aff([1, 2, 3, 4]) }));
        assert.isTrue(enough.personal);
        assert.lengthOf(enough.items, 8);
        assert.sameMembers(
            enough.items.slice(0, 4).map((entry) => entry.id),
            [1, 2, 3, 4],
        );
    });

    test("curated filler keeps the merchant's order; automatic filler goes by quality", ({ assert }) => {
        const pool = [item(1, { pop: 1 }), item(2, { pop: 100 }), item(3, { pop: 50 })];
        const curated = rankDealsForYou(input({ pool, count: 3 }));
        assert.deepEqual(
            curated.items.map((entry) => entry.id),
            [1, 2, 3],
        );
        const automatic = rankDealsForYou(input({ pool, count: 3, curated: false }));
        assert.deepEqual(
            automatic.items.map((entry) => entry.id),
            [2, 3, 1],
        );
    });

    test("cart and recently bought items never appear; dishonest discounts never lead", ({ assert }) => {
        const pool = [item(1), item(2, { qualifies: false }), item(3), item(4), item(5)];
        const result = rankDealsForYou(input({ pool, excluded: new Set([1]), affinity: aff([2, 3, 4, 5]), count: 5 }));
        const ids = result.items.map((entry) => entry.id);
        assert.notInclude(ids, 1);
        assert.equal(ids.at(-1), 2, "the dishonest one only fills, last");
        assert.isFalse(result.items.at(-1)!.relevant);
        assert.equal(result.relevant, 3);
    });

    test("caps: at most two from one leaf category when the candidates span three or more", ({ assert }) => {
        const pool = [
            ...[1, 2, 3, 4, 5].map((id) => item(id, { categories: [10] })),
            item(6, { categories: [11] }),
            item(7, { categories: [12] }),
        ];
        const result = rankDealsForYou(input({ pool, affinity: aff([1, 2, 3, 4, 5, 6, 7]), count: 7 }));
        const relevantInTen = result.items.filter(
            (entry) => entry.relevant && pool.find((p) => p.id === entry.id)!.categories[0] === 10,
        );
        assert.lengthOf(relevantInTen, 2);
        assert.lengthOf(result.items, 7, "capped-out items still fill");
    });
});

test.group("Recs — the holdout read (§7.3)", () => {
    test("erfc and the sample-ratio check", ({ assert }) => {
        assert.closeTo(erfc(0), 1, 1e-7);
        assert.closeTo(erfc(1), 0.157299, 1e-6);
        assert.closeTo(sampleRatioP(900, 100)!, 1, 1e-6);
        assert.isBelow(sampleRatioP(500, 500)!, 0.001);
        assert.isNull(sampleRatioP(0, 0));
    });

    test("collecting below the minimum sample or before 14 days", ({ assert }) => {
        const strata = [{ treatment: { n: 900, x: 90 }, holdout: { n: 100, x: 10 } }];
        assert.equal(readExperiment(strata, { minHoldout: 200, days: 30 }).status, "collecting");
        assert.equal(readExperiment(strata, { minHoldout: 50, days: 7 }).status, "collecting");
    });

    test("a mismatched split stops the read", ({ assert }) => {
        const strata = [{ treatment: { n: 1000, x: 100 }, holdout: { n: 1000, x: 100 } }];
        assert.equal(readExperiment(strata, { minHoldout: 200, days: 30 }).status, "srm");
    });

    test("a pooled gain with its interval", ({ assert }) => {
        const strata = [
            { treatment: { n: 9000, x: 1080 }, holdout: { n: 1000, x: 100 } },
            { treatment: { n: 4500, x: 540 }, holdout: { n: 500, x: 50 } },
        ];
        const read = readExperiment(strata, { minHoldout: 200, days: 20 });
        assert.equal(read.status, "ok");
        assert.closeTo(read.lift!, 0.2, 0.01);
        assert.isBelow(read.ci_low!, read.lift!);
        assert.isAbove(read.ci_high!, read.lift!);
        assert.equal(read.shops, 2);
        assert.closeTo(read.holdout.rate!, 0.1, 1e-9);
    });
});
