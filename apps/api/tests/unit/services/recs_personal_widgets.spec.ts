import { test } from "@japa/runner";

import { type DealsForYouInput, type PoolItem, rankDealsForYou } from "#services/recs/deals_for_you";
import {
    categoriesOf,
    childrenOf,
    dominantSeed,
    keepShoppingProducts,
    neighborRelevance,
    rankCardCategories,
    rankPickProducts,
    RECENCY_DECAY,
    scoreRelatedViewed,
    subcategoryTiles,
} from "#services/recs/personal_widgets";
import type { CategoryAffinity, CategoryFacts } from "#services/recs/profile";

const NOW = new Date("2026-12-04T12:00:00Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000);

/** Root 1 (children 11–15), root 2 (child 21), root 3; every listing big enough unless overridden. */
function facts(overrides: Partial<CategoryFacts> = {}): CategoryFacts {
    const parents = new Map<number, number | null>([
        [1, null],
        [2, null],
        [3, null],
        [11, 1],
        [12, 1],
        [13, 1],
        [14, 1],
        [15, 1],
        [21, 2],
        [111, 11],
    ]);
    return {
        parents,
        ownSellable: new Map([...parents.keys()].map((id) => [id, 10])),
        productShare: new Map([...parents.keys()].map((id) => [id, id < 10 ? 0.3 : 0.05])),
        viewShare: null,
        ...overrides,
    };
}

const aff = (a: number, evidence = 2, eligible = true): CategoryAffinity => ({ a, evidence, eligible });

test.group("Recs — Phase 1 personal widget scorers (§4.8)", () => {
    test("nbr(j) is the best recency-weighted list rank over the seeds; seeds score nothing", ({ assert }) => {
        const lists = new Map([
            [1, [10, 11, 2]],
            [2, [11, 12]],
        ]);
        const nbr = neighborRelevance([1, 2], lists);
        assert.equal(nbr.get(10), 1);
        assert.closeTo(nbr.get(11)!, Math.max(1 - 1 / 30, RECENCY_DECAY * 1), 1e-9);
        assert.closeTo(nbr.get(12)!, RECENCY_DECAY * (1 - 1 / 30), 1e-9);
        assert.isFalse(nbr.has(2), "a seed is never its own neighbour");
    });

    test("W9 sums over the newest 5 seeds with ρ^(t−1); a sixth seed adds nothing", ({ assert }) => {
        const lists = new Map<number, number[]>([
            [1, [100]],
            [2, [100, 200]],
            [3, []],
            [4, []],
            [5, []],
            [6, [300]],
        ]);
        const scored = scoreRelatedViewed([1, 2, 3, 4, 5, 6], lists);
        assert.deepEqual(
            scored.map((entry) => entry.id),
            [100, 200],
        );
        assert.closeTo(scored[0]!.score, 1 + RECENCY_DECAY, 1e-9);
        assert.closeTo(scored[1]!.score, RECENCY_DECAY * (1 - 1 / 30), 1e-9);
    });

    test("the single-seed title needs one seed carrying 70% of the shown list", ({ assert }) => {
        const one = scoreRelatedViewed([1, 2], new Map([[1, [10, 11, 12]]]));
        assert.equal(dominantSeed([10, 11, 12], one), 1);
        const shared = scoreRelatedViewed(
            [1, 2],
            new Map([
                [1, [10, 11]],
                [2, [12, 13]],
            ]),
        );
        assert.isNull(dominantSeed([10, 11, 12, 13], shared));
        assert.isNull(dominantSeed([], shared));
    });

    test("card categories: first two levels, eligible, by a(c); no ancestor + descendant pair; no recent purchase", ({
        assert,
    }) => {
        const affinity = new Map([
            [1, aff(0.6)],
            [11, aff(0.5)],
            [111, aff(0.9)],
            [2, aff(0.3)],
            [3, aff(0.4, 1, false)],
        ]);
        assert.deepEqual(rankCardCategories(affinity, facts(), new Set(), 4), [1, 2], "depth 2 and ineligible never get cards");
        assert.deepEqual(rankCardCategories(affinity, facts(), new Set([1]), 4), [11, 2]);
        assert.deepEqual(rankCardCategories(affinity, facts(), new Set(), 1), [1]);
    });

    test("keep shopping: views in the category from the last 14 days, not bought, newest first; needs 2", ({ assert }) => {
        const productCategories = new Map<number, number[]>([
            [1, [11]],
            [2, [12]],
            [3, [12]],
            [4, [21]],
            [5, [11]],
        ]);
        const viewed = [
            { id: 1, at: daysAgo(3) },
            { id: 2, at: daysAgo(1) },
            { id: 3, at: daysAgo(20) },
            { id: 4, at: daysAgo(1) },
            { id: 5, at: daysAgo(2) },
        ];
        const parents = facts().parents;
        assert.deepEqual(keepShoppingProducts(1, viewed, productCategories, parents, new Set(), NOW), [2, 5, 1]);
        assert.deepEqual(keepShoppingProducts(1, viewed, productCategories, parents, new Set([2, 5]), NOW), null);
        assert.isNull(keepShoppingProducts(2, viewed, productCategories, parents, new Set(), NOW));
    });

    test("sub-category tiles need 4 children with an 8-product listing; engaged children lead", ({ assert }) => {
        const base = facts();
        const children = childrenOf(base.parents);
        assert.deepEqual(children.get(1), [11, 12, 13, 14, 15]);
        const affinity = new Map([
            [14, aff(0.4, 1)],
            [12, aff(0.2, 1)],
            [13, aff(0.9, 0)],
        ]);
        assert.deepEqual(subcategoryTiles(1, children, base, affinity), [14, 12, 11, 13]);
        const small = facts({
            ownSellable: new Map([
                [11, 10],
                [12, 10],
                [13, 10],
                [14, 3],
                [15, 2],
            ]),
        });
        assert.isNull(subcategoryTiles(1, children, small, affinity), "three qualifying children: product tiles");
        assert.isNull(subcategoryTiles(2, children, base, affinity));
    });

    test("product tiles: 0.6 · rank(pop) + 0.4 · nbr, then on-sale first", ({ assert }) => {
        const candidates = [
            { id: 1, pop: 50, onSale: false },
            { id: 2, pop: 40, onSale: false },
            { id: 3, pop: 30, onSale: true },
            { id: 4, pop: 20, onSale: false },
            { id: 5, pop: 10, onSale: false },
        ];
        assert.deepEqual(rankPickProducts(candidates, new Map()), [3, 1, 2, 4]);
        assert.deepEqual(rankPickProducts(candidates, new Map([[5, 1]])), [3, 1, 2, 5], "a neighbour of the views climbs");
    });

    test("categoriesOf walks every product's ancestors", ({ assert }) => {
        assert.sameMembers([...categoriesOf([7], new Map([[7, [111]]]), facts().parents)], [111, 11, 1]);
    });

    test("W8's neighbour term: a deal near a viewed product is relevant without any category evidence", ({ assert }) => {
        const pool: PoolItem[] = [1, 2, 3, 4, 5, 6].map((id) => ({
            id,
            categories: [id],
            brandId: null,
            price: 100_000 + id * 37_000,
            discount: 0.2,
            qualifies: true,
            startedAt: null,
            endsAt: null,
            capLeft: null,
            pop: id,
        }));
        const input: DealsForYouInput = {
            pool,
            curated: true,
            viewedAt: new Map(),
            priceAtView: new Map(),
            affinity: new Map(),
            parents: new Map(),
            excluded: new Set(),
            shownByRecent: new Set(),
            count: 6,
            now: NOW,
        };
        const without = rankDealsForYou(input);
        assert.equal(without.relevant, 0);
        const withNbr = rankDealsForYou({
            ...input,
            neighbor: new Map([
                [5, 1],
                [2, 0.8],
                [3, 0.6],
                [6, 0.4],
            ]),
        });
        assert.equal(withNbr.relevant, 4);
        assert.isTrue(withNbr.personal);
        assert.equal(withNbr.items[0]!.id, 5);
        assert.deepEqual(withNbr.items[0]!.reasons, ["related"]);
        assert.isNull(withNbr.items[0]!.categoryId);
    });
});
