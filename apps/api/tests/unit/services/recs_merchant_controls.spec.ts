import { test } from "@japa/runner";

import { NEIGHBOR_SOURCE } from "#services/recs/blend";
import { promisesPersonalPrice } from "#services/recs/merchant_controls";
import { candidatesOf } from "#services/recs/related";
import { type MerchantExclusions, merchantExclusionReason, NO_EXCLUSIONS, rerank } from "#services/recs/rerank";

/** The merchant's controls in the pure layers (`docs/recommendations-reference.md`). */

const PARENTS = new Map<number, number | null>([
    [10, null],
    [11, 10],
    [12, 11],
    [20, null],
]);

const exclusions = (overrides: Partial<MerchantExclusions>): MerchantExclusions => ({ ...NO_EXCLUSIONS, ...overrides });

test.group("Recs — merchant exclusions and picks (pure)", () => {
    test("an exclusion names its reason: the product, a category above it, or any of its brands", ({ assert }) => {
        const rules = exclusions({ productIds: new Set([1]), categoryIds: new Set([10]), brandIds: new Set([7]) });
        assert.equal(merchantExclusionReason({ id: 1, categories: [20] }, rules, PARENTS), "product");
        assert.equal(merchantExclusionReason({ id: 2, categories: [12] }, rules, PARENTS), "category", "a grandchild of 10");
        assert.equal(merchantExclusionReason({ id: 3, categories: [20], brandId: 5, brands: [5, 7] }, rules, PARENTS), "brand");
        assert.equal(merchantExclusionReason({ id: 4, categories: [20], brandId: 7 }, rules, PARENTS), "brand", "brandId alone");
        assert.isNull(merchantExclusionReason({ id: 5, categories: [20], brandId: 5, brands: [5] }, rules, PARENTS));
    });

    test("the re-ranker drops an excluded brand but keeps a merchant pick of it", ({ assert }) => {
        const facts = new Map(
            [1, 2, 3].map((id) => [
                id,
                {
                    id,
                    categories: [20],
                    brandId: id === 1 ? null : 7,
                    brands: id === 1 ? [] : [7],
                    price: 1_000,
                    showable: true,
                    pop: 0,
                },
            ]),
        );
        const result = rerank(
            [
                { id: 3, score: 1, pinned: true },
                { id: 2, score: 1 },
                { id: 1, score: 0.5 },
            ],
            { facts, parents: PARENTS, count: 3, exclusions: exclusions({ brandIds: new Set([7]) }), diversity: false },
        );
        assert.deepEqual(result.ids, [3, 1]);
    });

    test("read-time candidates: current picks first and pinned, stored picks no longer chosen dropped, picks only when automatic is off", ({
        assert,
    }) => {
        const list = {
            ids: [5, 6, 7],
            sources: [NEIGHBOR_SOURCE.picked, NEIGHBOR_SOURCE.co_view, NEIGHBOR_SOURCE.content],
            scores: [1, 0.8, 0.4],
        };
        const on = candidatesOf(list, [9, 6], true);
        assert.deepEqual(
            on.candidates.map((candidate) => [candidate.id, candidate.pinned === true]),
            [
                [9, true],
                [6, true],
                [7, false],
            ],
        );
        assert.equal(on.origin.get(6), "picked");
        assert.equal(on.origin.get(7), "content");
        const off = candidatesOf(list, [9], false);
        assert.deepEqual(
            off.candidates.map((candidate) => candidate.id),
            [9],
        );
    });

    test("a card headline may not promise a personal price (PR-10), whatever its spelling", ({ assert }) => {
        assert.isTrue(promisesPersonalPrice("تخفیف ویژهٔ شما"));
        assert.isTrue(promisesPersonalPrice("فقط\u200cبرای شما"));
        assert.isTrue(promisesPersonalPrice("Deals JUST FOR YOU"));
        assert.isTrue(promisesPersonalPrice("مخصوص شما"));
        assert.isFalse(promisesPersonalPrice("آماده برای ورزش"));
        assert.isFalse(promisesPersonalPrice("Gear up to get fit"));
    });
});
