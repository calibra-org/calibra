import { test } from "@japa/runner";

import {
    blendWeight,
    buildProductLists,
    listChanged,
    type ListInput,
    MIN_ALSO_VIEWED,
    NEIGHBOR_SOURCE,
    positionRank,
} from "#services/recs/blend";
import { ContentModel, type ContentProduct, priceSimilarity, titleTokens, treeSimilarity } from "#services/recs/content";
import {
    type Basket,
    buildCooccurrence,
    decayWeight,
    LLR_THRESHOLD,
    logLikelihoodRatio,
    MAX_BASKET_ITEMS,
    normalizeBasket,
    pairLlr,
    shrunkCosine,
    zScore,
} from "#services/recs/cooccurrence";
import type { Neighbor } from "#services/recs/cooccurrence";
import { bootstrapMean, hitAndNdcg } from "#services/recs/eval";
import { plantStructure, seededRandom } from "#services/recs/planted";
import { type CandidateFacts, diversify, inExcludedCategory, rerank } from "#services/recs/rerank";
import { buyerBaskets, type OrderRecord, sessionBasket } from "#services/recs/signals";

const basket = (owner: string, ids: number[], weight = 1): Basket => ({
    owner,
    weight,
    items: ids.map((productId) => ({ productId, weight: 1 })),
});

const neighbor = (id: number, score = 0.5): Neighbor => ({ id, score, nij: 1, support: 3, llr: 20 });

test.group("Recs engine — log-likelihood ratio (§4.4's computed examples)", () => {
    test("one visitor's two rare products in a 2,000-visit shop: G² = 31.6", ({ assert }) => {
        assert.approximately(pairLlr(2, 2, 2, 2_000), 31.6, 0.1);
    });

    test("a 300-visit shop, n_i = n_j = 3 with two shared visits: G² = 16.4", ({ assert }) => {
        assert.approximately(pairLlr(2, 3, 3, 300), 16.4, 0.1);
    });

    test("a mid-popular pair (n = 2,000, n_i = n_j = 30, n_ij = 3) fails τ = 10.83: G² = 6.7", ({ assert }) => {
        const g2 = pairLlr(3, 30, 30, 2_000);
        assert.approximately(g2, 6.7, 0.1);
        assert.isBelow(g2, LLR_THRESHOLD);
    });

    test("independence scores zero; empty and degenerate tables are safe", ({ assert }) => {
        assert.approximately(logLikelihoodRatio(10, 10, 10, 10), 0, 1e-9);
        assert.equal(logLikelihoodRatio(0, 0, 0, 0), 0);
        assert.isAtLeast(logLikelihoodRatio(5, 0, 0, 0), 0);
    });

    test("shrunk cosine and the z-score", ({ assert }) => {
        assert.approximately(shrunkCosine(5, 10, 10), 0.5 * 0.5, 1e-9);
        assert.equal(shrunkCosine(0, 10, 10), 0);
        assert.approximately(zScore(10, 20, 20, 100), (10 - 4) / 2, 1e-9);
    });

    test("decay halves at the half-life and never exceeds 1", ({ assert }) => {
        assert.approximately(decayWeight(30 * 86_400_000, 30), 0.5, 1e-9);
        assert.equal(decayWeight(-5, 30), 1);
    });
});

test.group("Recs engine — co-occurrence gates (D6)", () => {
    test("one person can never create a pair, however often they repeat it", ({ assert }) => {
        const baskets = [
            ...Array.from({ length: 10 }, () => basket("owner", [1, 2])),
            ...Array.from({ length: 200 }, (_, i) => basket(`noise-${i}`, [100 + (i % 50), 200 + (i % 37)])),
        ];
        const result = buildCooccurrence(baskets, { minSupport: 3 });
        assert.isUndefined(result.neighbors.get(1));
        assert.equal(result.support.get(1), 1);
    });

    test("three distinct visitors pass the support gate; two do not", ({ assert }) => {
        const noise = Array.from({ length: 300 }, (_, i) => basket(`n-${i}`, [100 + (i % 60), 200 + (i % 41)]));
        const three = buildCooccurrence([...noise, basket("a", [1, 2]), basket("b", [1, 2]), basket("c", [1, 2])], {
            minSupport: 3,
        });
        assert.deepEqual(
            three.neighbors.get(1)?.map((n) => n.id),
            [2],
        );
        assert.equal(three.neighbors.get(1)?.[0]?.support, 3);
        const two = buildCooccurrence([...noise, basket("a", [1, 2]), basket("b", [1, 2])], { minSupport: 3 });
        assert.isUndefined(two.neighbors.get(1));
    });

    test("co-buy needs only two distinct buyers", ({ assert }) => {
        const noise = Array.from({ length: 100 }, (_, i) => basket(`n-${i}`, [100 + (i % 30), 200 + (i % 23)]));
        const result = buildCooccurrence([...noise, basket("b1", [1, 2]), basket("b2", [1, 2])], { minSupport: 2 });
        assert.deepEqual(
            result.neighbors.get(2)?.map((n) => n.id),
            [1],
        );
    });

    test("a negative association is never kept, even with support", ({ assert }) => {
        /** 1 and 2 are each very common and rarely together: n_ij below n_i·n_j / n. */
        const baskets = [
            ...Array.from({ length: 50 }, (_, i) => basket(`x-${i}`, [1, 300 + i])),
            ...Array.from({ length: 50 }, (_, i) => basket(`y-${i}`, [2, 400 + i])),
            basket("a", [1, 2]),
            basket("b", [1, 2]),
            basket("c", [1, 2]),
        ];
        assert.isUndefined(buildCooccurrence(baskets, { minSupport: 3 }).neighbors.get(1));
    });

    test("baskets keep their first 20 distinct products; single-product baskets count for nothing", ({ assert }) => {
        const items = Array.from({ length: 30 }, (_, i) => ({ productId: i + 1, weight: 1 }));
        items.push({ productId: 3, weight: 0.25 });
        assert.lengthOf(normalizeBasket(items), MAX_BASKET_ITEMS);
        const result = buildCooccurrence([basket("a", [1]), basket("b", [1, 2])], { minSupport: 1, tau: 0 });
        assert.equal(result.baskets, 1);
        assert.equal(result.total, 1);
    });

    test("a view reached through a rec click weighs 0.25 in the pair count", ({ assert }) => {
        const noise = Array.from({ length: 300 }, (_, i) => basket(`n-${i}`, [100 + (i % 60), 200 + (i % 41)]));
        const viaRec = (owner: string): Basket => ({
            owner,
            weight: 1,
            items: [
                { productId: 1, weight: 1 },
                { productId: 2, weight: 0.25 },
            ],
        });
        const full = buildCooccurrence([...noise, ...["a", "b", "c", "d"].map((o) => basket(o, [1, 2]))], { minSupport: 3 });
        const damped = buildCooccurrence([...noise, ...["a", "b", "c", "d"].map(viaRec)], { minSupport: 3, tau: 0 });
        assert.approximately(full.neighbors.get(1)![0]!.nij, 4, 1e-9);
        assert.approximately(damped.neighbors.get(1)![0]!.nij, 1, 1e-9);
    });

    test("neighbours are ranked by shrunk cosine and capped per item", ({ assert }) => {
        const baskets: Basket[] = [];
        for (let i = 0; i < 400; i += 1) baskets.push(basket(`n-${i}`, [1000 + (i % 97), 2000 + (i % 89)]));
        for (const [other, people] of [
            [2, 8],
            [3, 4],
        ] as const) {
            for (let p = 0; p < people; p += 1) baskets.push(basket(`p-${other}-${p}`, [1, other]));
        }
        const result = buildCooccurrence(baskets, { minSupport: 3, perItem: 1 });
        assert.deepEqual(
            result.neighbors.get(1)?.map((n) => n.id),
            [2],
        );
    });
});

test.group("Recs engine — planted structure (§7.1)", () => {
    test("recovers ≥ 90% of planted pairs in the top 10, no single-visitor control pair, < 1% false pairs", ({ assert }) => {
        for (const seed of [1, 2, 3]) {
            const planted = plantStructure({ seed });
            const result = buildCooccurrence(planted.baskets, { minSupport: 3 });
            let recovered = 0;
            for (const [a, b] of planted.plantedPairs) {
                const top = (result.neighbors.get(a) ?? []).slice(0, 10).map((n) => n.id);
                if (top.includes(b)) recovered += 1;
            }
            assert.isAtLeast(recovered / planted.plantedPairs.length, 0.9, `seed ${seed}: recovery`);
            for (const [a, b] of planted.controlPairs) {
                assert.notInclude(
                    (result.neighbors.get(a) ?? []).map((n) => n.id),
                    b,
                    `seed ${seed}: control pair ${a}-${b}`,
                );
            }
            const plantedSet = new Set(planted.plantedPairs.map(([a, b]) => `${a}:${b}`));
            const random = seededRandom(seed + 100);
            let tested = 0;
            let falsePairs = 0;
            while (tested < 2_000) {
                const a = planted.productIds[Math.floor(random() * planted.productIds.length)]!;
                const b = planted.productIds[Math.floor(random() * planted.productIds.length)]!;
                if (a === b || plantedSet.has(`${Math.min(a, b)}:${Math.max(a, b)}`)) continue;
                tested += 1;
                if ((result.neighbors.get(a) ?? []).some((n) => n.id === b)) falsePairs += 1;
            }
            assert.isBelow(falsePairs / tested, 0.01, `seed ${seed}: false-pair rate`);
        }
    });

    test("the generator is deterministic", ({ assert }) => {
        assert.deepEqual(plantStructure({ seed: 5 }).plantedPairs, plantStructure({ seed: 5 }).plantedPairs);
    });
});

function product(id: number, overrides: Partial<ContentProduct> = {}): ContentProduct {
    return { id, categories: [11], brands: [], price: 1_000_000, names: [], terms: [], ...overrides };
}

/** Root 1 → children 10 (phones) and 20 (accessories) → leaves 11, 12 under 10 and 21 under 20. */
const PARENTS = new Map<number, number | null>([
    [1, null],
    [10, 1],
    [20, 1],
    [11, 10],
    [12, 10],
    [21, 20],
]);

test.group("Recs engine — content similarity (§4.5)", () => {
    test("title words are folded like the search documents (Persian digits, Arabic yeh / kaf, ZWNJ)", ({ assert }) => {
        assert.deepEqual(titleTokens(["گوشي سامسونگ ۲۵۶ گیگ"]), ["گوشی", "سامسونگ", "256", "گیگ"]);
        assert.deepEqual(titleTokens(["Galaxy A55"]), ["galaxy", "a55"]);
    });

    test("tree, price and brand components", ({ assert }) => {
        assert.equal(treeSimilarity([11], [11], PARENTS), 1);
        assert.approximately(treeSimilarity([11], [12], PARENTS), 2 / 3, 1e-9);
        assert.approximately(treeSimilarity([11], [21], PARENTS), 1 / 3, 1e-9);
        assert.equal(priceSimilarity(100, 100), 1);
        assert.approximately(priceSimilarity(100, 200), 0.5, 1e-9);
        assert.equal(priceSimilarity(null, 100), 0);
    });

    test("alternatives and complements are told apart by similarity, not by the leaf alone (D7)", ({ assert }) => {
        const catalog = [
            product(1, { names: ["گوشی سامسونگ گلکسی A55 256 گیگ"], brands: [5], price: 30_000_000, terms: ["t:1", "t:2"] }),
            product(2, { names: ["گوشی سامسونگ گلکسی A35 128 گیگ"], brands: [5], price: 22_000_000, terms: ["t:1", "t:3"] }),
            /** The case shares the leaf (a coarse tree) but nothing else. */
            product(3, { names: ["قاب سیلیکونی ژله‌ای"], brands: [9], price: 400_000, terms: ["t:9"] }),
            product(4, { names: ["شارژر سریع ۲۵ وات"], categories: [21], brands: [9], price: 900_000 }),
        ];
        const model = new ContentModel(catalog, PARENTS);
        assert.isTrue(model.isAlternative(1, 2));
        assert.isFalse(model.isAlternative(1, 3));
        assert.isFalse(model.isAlternative(1, 4));
        const list = model.neighbors(1);
        assert.equal(list[0]?.id, 2);
        assert.isAbove(model.similarity(1, 2).attr, model.similarity(1, 3).attr);
    });

    test("candidates come from the parent group; uncategorised products compare with each other", ({ assert }) => {
        const model = new ContentModel(
            [
                product(1),
                product(2, { categories: [12] }),
                product(3, { categories: [21] }),
                product(4, { categories: [] }),
                product(5, { categories: [] }),
            ],
            PARENTS,
        );
        assert.sameMembers(model.candidates(1), [2]);
        assert.sameMembers(model.candidates(4), [5]);
    });
});

function listInput(overrides: Partial<ListInput> = {}): ListInput {
    return {
        productId: 1,
        support: 0,
        coView: [],
        coCart: [],
        coBuy: [],
        content: [],
        similarPicks: [],
        goesWithPicks: [],
        eligible: new Set(Array.from({ length: 100 }, (_, i) => i + 1)),
        attr: () => 0.5,
        isAlternative: () => false,
        ...overrides,
    };
}

test.group("Recs engine — blending per product (§4.6)", () => {
    test("w_i = s_i / (s_i + 20) and rank positions", ({ assert }) => {
        assert.equal(blendWeight(0), 0);
        assert.equal(blendWeight(20), 0.5);
        assert.approximately(blendWeight(180), 0.9, 1e-9);
        assert.equal(positionRank(1), 1);
        assert.approximately(positionRank(30), 1 - 29 / 30, 1e-9);
        assert.equal(positionRank(31), 0);
    });

    test("a product without co-view support is content-only; a busy one leans on behaviour", ({ assert }) => {
        const content = [10, 11, 12].map((id) => ({ id, score: 0.9, alternative: true }));
        const coView = [20, 21, 22].map((id) => neighbor(id));
        const cold = buildProductLists(listInput({ support: 0, content, coView }));
        assert.deepEqual(
            cold
                .find((l) => l.kind === "similar")!
                .entries.map((e) => e.id)
                .slice(0, 3),
            [10, 11, 12],
        );
        const busy = buildProductLists(listInput({ support: 400, content, coView }));
        const similar = busy.find((l) => l.kind === "similar")!.entries;
        assert.deepEqual(
            similar.slice(0, 3).map((e) => e.id),
            [20, 21, 22],
        );
        assert.equal(similar[0]!.source, "co_view");
    });

    test("merchant picks come first in their order; W1 drops co-viewed items with no resemblance", ({ assert }) => {
        const lists = buildProductLists(
            listInput({
                support: 400,
                similarPicks: [50, 51, 1],
                coView: [neighbor(20), neighbor(21)],
                attr: (j) => (j === 21 ? 0.05 : 0.5),
            }),
        );
        const similar = lists.find((l) => l.kind === "similar")!.entries;
        assert.deepEqual(
            similar.map((e) => e.id),
            [50, 51, 20],
        );
        assert.equal(similar[0]!.source, "picked");
    });

    test("also-viewed needs 4 gated neighbours", ({ assert }) => {
        const three = buildProductLists(listInput({ coView: [20, 21, 22].map((id) => neighbor(id)) }));
        assert.isUndefined(three.find((l) => l.kind === "also_viewed"));
        const four = buildProductLists(listInput({ coView: [20, 21, 22, 23].map((id) => neighbor(id)) }));
        assert.lengthOf(four.find((l) => l.kind === "also_viewed")!.entries, MIN_ALSO_VIEWED);
    });

    test("goes-with: picks, then co-buy, then co-cart; alternatives dropped unless picked", ({ assert }) => {
        const lists = buildProductLists(
            listInput({
                goesWithPicks: [60],
                coBuy: [neighbor(30), neighbor(31)],
                coCart: [neighbor(31), neighbor(32), neighbor(33)],
                isAlternative: (j) => j === 31 || j === 60 || j === 33,
            }),
        );
        const goes = lists.find((l) => l.kind === "goes_with")!.entries;
        assert.deepEqual(
            goes.map((e) => [e.id, e.source]),
            [
                [60, "picked"],
                [30, "co_buy"],
                [32, "co_cart"],
            ],
        );
    });

    test("ineligible products never enter a list; automatic off keeps only the picks", ({ assert }) => {
        const lists = buildProductLists(
            listInput({
                eligible: new Set([10, 50]),
                content: [10, 11].map((id) => ({ id, score: 0.9, alternative: true })),
                similarPicks: [50],
                automaticOff: true,
            }),
        );
        assert.deepEqual(
            lists.find((l) => l.kind === "similar")!.entries.map((e) => e.id),
            [50],
        );
        assert.lengthOf(lists, 1);
    });

    test("hysteresis: a small reshuffle writes nothing; two new items, a pick change or a lost item rewrite", ({ assert }) => {
        const entry = (id: number, source: "content" | "picked" = "content") => ({ id, score: 1, source });
        const previous = { ids: [1, 2, 3, 4, 5], sources: [5, 5, 5, 5, 5] };
        const eligible = new Set([1, 2, 3, 4, 5, 6, 7]);
        assert.isFalse(
            listChanged(
                previous,
                [2, 1, 3, 4, 5].map((id) => entry(id)),
                eligible,
            ),
        );
        assert.isFalse(
            listChanged(
                previous,
                [1, 2, 3, 4, 6].map((id) => entry(id)),
                eligible,
            ),
        );
        assert.isTrue(
            listChanged(
                previous,
                [1, 2, 3, 6, 7].map((id) => entry(id)),
                eligible,
            ),
        );
        assert.isTrue(
            listChanged(
                previous,
                [1, 2, 3, 4].map((id) => entry(id)),
                eligible,
            ),
            "a different count",
        );
        assert.isTrue(listChanged(previous, [entry(6, "picked"), ...[1, 2, 3, 4].map((id) => entry(id))], eligible));
        assert.isTrue(
            listChanged(
                previous,
                [1, 2, 3, 4, 5].map((id) => entry(id)),
                new Set([1, 2, 3, 4]),
            ),
            "lost item",
        );
        assert.isTrue(listChanged(null, [entry(1)], eligible));
        assert.isFalse(listChanged(null, [], eligible));
        assert.equal(NEIGHBOR_SOURCE.content, 5);
    });
});

function facts(id: number, overrides: Partial<CandidateFacts> = {}): CandidateFacts {
    return { id, categories: [id], brandId: null, price: 1_000 * id, showable: true, pop: 0, ...overrides };
}

test.group("Recs engine — the re-ranking layer (§4.9)", () => {
    const factsMap = (list: CandidateFacts[]) => new Map(list.map((f) => [f.id, f]));

    test("hard filters: unshowable, anchor, cart, purchases, not interested, shown, merchant exclusions", ({ assert }) => {
        const all = factsMap([
            facts(1),
            facts(2, { showable: false }),
            facts(3),
            facts(4),
            facts(5),
            facts(6),
            facts(7),
            facts(8, { categories: [21] }),
            facts(9),
        ]);
        const result = rerank(
            [1, 2, 3, 4, 5, 6, 7, 8, 9, 9, 404].map((id) => ({ id, score: 10 - id / 10 })),
            {
                facts: all,
                parents: PARENTS,
                count: 10,
                anchors: new Set([1]),
                cart: new Set([3]),
                purchased: new Set([4]),
                notInterested: new Set([5]),
                shown: new Set([6]),
                exclusions: {
                    productIds: new Set([7]),
                    categoryIds: new Set([20]),
                    brandIds: new Set(),
                    automaticOff: new Set(),
                },
                diversity: false,
            },
        );
        assert.deepEqual(result.ids, [9]);
    });

    test("merchant picks stay first even when excluded; honest-only widgets keep honest discounts", ({ assert }) => {
        const all = factsMap([facts(1), facts(2), facts(3)]);
        const result = rerank(
            [
                { id: 3, score: 1 },
                { id: 2, score: 0.5, pinned: true },
                { id: 1, score: 0.9 },
            ],
            {
                facts: all,
                parents: PARENTS,
                count: 3,
                exclusions: { productIds: new Set([2]), categoryIds: new Set(), brandIds: new Set(), automaticOff: new Set() },
                diversity: false,
            },
        );
        assert.deepEqual(result.ids, [2, 3, 1]);
        const honest = rerank(
            [1, 2, 3].map((id) => ({ id, score: 1 })),
            {
                facts: all,
                parents: PARENTS,
                count: 3,
                honestOnly: new Set([2]),
            },
        );
        assert.deepEqual(honest.ids, [2]);
    });

    test("the minimum count reports a short list", ({ assert }) => {
        const result = rerank([{ id: 1, score: 1 }], { facts: factsMap([facts(1)]), parents: PARENTS, count: 6, minCount: 4 });
        assert.isFalse(result.enough);
        assert.deepEqual(result.ids, [1]);
    });

    test("category caps apply only across 3+ categories: at most half the list per category", ({ assert }) => {
        const items = [
            ...[1, 2, 3, 4, 5].map((id) => ({ item: { categories: [11], brandId: null, price: id }, score: 1, id })),
            { item: { categories: [12], brandId: null, price: 9e6 }, score: 0.2, id: 6 },
            { item: { categories: [21], brandId: null, price: 9e7 }, score: 0.2, id: 7 },
        ];
        const { picked } = diversify(items, PARENTS, 4);
        assert.isAtMost(picked.filter((p) => p.item.categories[0] === 11).length, 2);
        const twoCategories = items.filter((entry) => entry.id !== 7);
        const loose = diversify(twoCategories, PARENTS, 4);
        assert.lengthOf(loose.picked, 4);
    });

    test("excluded categories reach descendants", ({ assert }) => {
        assert.isTrue(inExcludedCategory([11], new Set([10]), PARENTS));
        assert.isFalse(inExcludedCategory([21], new Set([10]), PARENTS));
    });
});

test.group("Recs engine — baskets and the harness metrics", () => {
    test("a visit's basket keeps distinct products in time order, rec-click views at 0.25", ({ assert }) => {
        const at = new Date("2026-12-01T10:00:00Z");
        const result = sessionBasket(
            {
                sessionId: 1,
                visitor: "v",
                startedAt: at,
                views: [
                    { productId: 5, at, viaRec: false },
                    { productId: 6, at, viaRec: true },
                    { productId: 5, at, viaRec: false },
                ],
            },
            new Date(at.getTime() + 30 * 86_400_000),
        );
        assert.deepEqual(result.items, [
            { productId: 5, weight: 1 },
            { productId: 6, weight: 0.25 },
        ]);
        assert.approximately(result.weight, 0.5, 1e-9);
    });

    test("one buyer's orders within 30 days merge into one co-buy basket", ({ assert }) => {
        const day = (d: number) => new Date(Date.UTC(2026, 10, d));
        const orders: OrderRecord[] = [
            { orderId: 1, buyer: "c:1", at: day(1), productIds: [1] },
            { orderId: 2, buyer: "c:1", at: day(20), productIds: [2] },
            { orderId: 3, buyer: "c:1", at: new Date(Date.UTC(2026, 11, 15)), productIds: [3] },
            { orderId: 4, buyer: "c:2", at: day(2), productIds: [1, 2] },
        ];
        const baskets = buyerBaskets(orders, day(30));
        const forBuyer = baskets.filter((b) => b.owner === "b:c:1").map((b) => b.items.map((i) => i.productId));
        assert.deepEqual(forBuyer, [[1, 2], [3]]);
    });

    test("HR and NDCG@10", ({ assert }) => {
        assert.deepEqual(hitAndNdcg([5, 6, 7], new Set([5])), { hr: 1, ndcg: 1 });
        assert.approximately(hitAndNdcg([4, 5], new Set([5])).ndcg, 1 / Math.log2(3), 1e-9);
        assert.deepEqual(hitAndNdcg([1, 2], new Set([9])), { hr: 0, ndcg: 0 });
    });

    test("bootstrap intervals bracket the mean and are reproducible", ({ assert }) => {
        const values = Array.from({ length: 400 }, (_, i) => (i % 4 === 0 ? 1 : 0));
        const a = bootstrapMean(values);
        assert.approximately(a.value, 0.25, 1e-9);
        assert.isBelow(a.low, 0.25);
        assert.isAbove(a.high, 0.25);
        assert.deepEqual(bootstrapMean(values), a);
    });
});
