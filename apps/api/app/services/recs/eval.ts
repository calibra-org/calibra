import { buildProductLists, positionRank } from "#services/recs/blend";
import { buildCooccurrence, type CooccurrenceResult, RELATIONS } from "#services/recs/cooccurrence";
import { computeNeighborModel, type NeighborInputs, type NeighborModel } from "#services/recs/neighbors";
import { calibratedPick, mergeAlternately, PICKED_MAX, sumRankNormalized } from "#services/recs/personal_phase2";
import { seededRandom } from "#services/recs/planted";
import { withAncestors } from "#services/recs/profile";
import { diversitySimilarity } from "#services/recs/rerank";
import { type CatalogProduct, loadOrders, loadViewSessions, type OrderRecord, type ViewSession } from "#services/recs/signals";

/**
 * The offline evaluation harness (`docs/recommendations.md` §7.1). Split by time: train on the data up
 * to the split date T, test on the next `horizon` days (random splits and leave-one-out leak the
 * future). Three tasks:
 *
 * - `next_view`: in each test visit, for every position t ≥ 2, query with the last (up to 3) views
 *   before t and predict the view at t (W1, W2, W9). A view reached through a recommendation click is
 *   never a target: the live recommender caused it.
 * - `hidden_basket`: hide one product of a test order and predict it from the others (W3, W12, W13).
 * - `next_7_days`: from a visitor's views in the 30 days before T, predict the products they view in
 *   the 7 days after T (W8, W6, W9; seeds by recency, ρ = 0.7).
 *
 * Each strategy ranks the FULL catalog (sampled metrics can disagree with exact ones): its own scores
 * first, ties and the rest by training popularity. Metrics: HR@10 and NDCG@10 with a bootstrap 95%
 * interval over test events, catalog coverage, the mean popularity percentile of what is recommended
 * (popularity bias) and intra-list diversity. A shop counts toward a tier average only with at least
 * {@link MIN_TEST_EVENTS} test events for the task; smaller samples are reported but flagged.
 *
 * Reports aggregates only: no visitor, session or order identifier leaves the harness. The catalog is
 * today's (product features are not versioned), the behaviour is strictly split by time.
 */

export const TOP_N = 10;
export const MIN_TEST_EVENTS = 200;
export const BOOTSTRAP_SAMPLES = 1_000;
/** Recency decay of multi-seed queries (§4.8, W9). */
export const SEED_DECAY = 0.7;
const DAY_MS = 86_400_000;

export type EvalTask = "next_view" | "hidden_basket" | "next_7_days";
export const EVAL_TASKS: EvalTask[] = ["next_view", "hidden_basket", "next_7_days"];

/**
 * Strategies every run compares (§7.1's baselines); `hybrid_k*` sweeps the blend constant. The last
 * three are the Phase 2 gate's contestants on `next_7_days` (§3.4 W10 / W11): `category_picks` (W6's
 * category picks), `popular_in_categories` (W10) and `picked` (W11); W9 is `hybrid_k20`.
 */
export const EVAL_STRATEGIES = [
    "popularity",
    "same_category",
    "content",
    "co_view",
    "zscore",
    "hybrid_k5",
    "hybrid_k10",
    "hybrid_k20",
    "hybrid_k40",
    "goes_with",
    "category_picks",
    "popular_in_categories",
    "picked",
] as const;
export type EvalStrategy = (typeof EVAL_STRATEGIES)[number];

export interface EvalData {
    catalog: ReadonlyArray<CatalogProduct>;
    parents: ReadonlyMap<number, number | null>;
    /** Training inputs (windows ending at the split). */
    train: NeighborInputs;
    /** Training visits (popularity and the visitor histories of `next_7_days`). */
    trainSessions: ReadonlyArray<ViewSession>;
    trainOrders: ReadonlyArray<OrderRecord>;
    /** Test visits and orders, strictly after the split. */
    testSessions: ReadonlyArray<ViewSession>;
    testOrders: ReadonlyArray<OrderRecord>;
    split: Date;
}

export interface Interval {
    value: number;
    low: number;
    high: number;
}

export interface StrategyMetrics {
    strategy: EvalStrategy;
    events: number;
    /** Fewer than {@link MIN_TEST_EVENTS}: listed, never averaged into a tier. */
    belowMinimum: boolean;
    hr: Interval;
    ndcg: Interval;
    /** Distinct recommended products / showable products. */
    coverage: number;
    /** Mean popularity percentile of recommended products (1 = the most popular). */
    popularityBias: number;
    /** 1 − mean pairwise diversity similarity within a list (§4.9's sim_div). */
    diversity: number;
    /** Share of queries where the strategy produced at least one item of its own (before popularity fill). */
    ownShare: number;
}

export interface EvalReport {
    split: string;
    horizonDays: number;
    catalog: { products: number; showable: number };
    train: { visits: number; orders: number; pairs: { co_view: number; co_cart: number; co_buy: number } };
    tasks: Array<{ task: EvalTask; results: StrategyMetrics[] }>;
}

/** A query: seeds with their weights (the most recent first). */
interface Query {
    seeds: Array<{ id: number; weight: number }>;
    /** Relevant products. */
    targets: Set<number>;
}

type Scorer = (seeds: ReadonlyArray<{ id: number; weight: number }>) => Map<number, number>;

/** Decayed training popularity: views 1, purchases 5, half-life 7 days (§4.3). */
function trainingPopularity(data: EvalData): Map<number, number> {
    const pop = new Map<number, number>();
    const add = (id: number, weight: number, at: Date) => {
        const age = Math.max(0, data.split.getTime() - at.getTime());
        pop.set(id, (pop.get(id) ?? 0) + weight * 2 ** (-age / (7 * DAY_MS)));
    };
    for (const session of data.trainSessions) for (const view of session.views) add(view.productId, 1, view.at);
    for (const order of data.trainOrders) for (const id of order.productIds) add(id, 5, order.at);
    return pop;
}

/** Sum of seed-weighted neighbour scores from per-item lists. */
function listScorer(listOf: (id: number) => ReadonlyArray<{ id: number; score: number }>): Scorer {
    return (seeds) => {
        const scores = new Map<number, number>();
        for (const seed of seeds) {
            for (const neighbor of listOf(seed.id)) {
                scores.set(neighbor.id, (scores.get(neighbor.id) ?? 0) + seed.weight * neighbor.score);
            }
        }
        return scores;
    };
}

/** Rank-normalized list scorer: 1 − (r − 1) / K per list position (lists from different sources compare). */
function rankedListScorer(listOf: (id: number) => ReadonlyArray<{ id: number }>): Scorer {
    return listScorer((id) => listOf(id).map((entry, index) => ({ id: entry.id, score: positionRank(index + 1) })));
}

/** The strategies' scorers over a trained model. */
export function buildScorers(data: EvalData, model: NeighborModel, popularity: Map<number, number>): Map<EvalStrategy, Scorer> {
    const scorers = new Map<EvalStrategy, Scorer>();
    const showable = model.showable;
    const categoriesOf = new Map(data.catalog.map((product) => [product.id, product.categories]));
    const byCategory = new Map<number, number[]>();
    for (const product of data.catalog) {
        if (!showable.has(product.id)) continue;
        for (const category of product.categories) {
            const list = byCategory.get(category) ?? [];
            list.push(product.id);
            byCategory.set(category, list);
        }
    }
    for (const list of byCategory.values()) list.sort((a, b) => (popularity.get(b) ?? 0) - (popularity.get(a) ?? 0) || a - b);

    scorers.set("popularity", () => new Map());
    scorers.set(
        "same_category",
        rankedListScorer((id) =>
            [...new Set((categoriesOf.get(id) ?? []).flatMap((category) => byCategory.get(category) ?? []))].map((other) => ({
                id: other,
            })),
        ),
    );
    const contentCache = new Map<number, Array<{ id: number; score: number }>>();
    const contentOf = (id: number) => {
        let list = contentCache.get(id);
        if (!list) {
            list = model.content.neighbors(id, undefined, showable);
            contentCache.set(id, list);
        }
        return list;
    };
    scorers.set("content", rankedListScorer(contentOf));
    scorers.set(
        "co_view",
        rankedListScorer((id) => model.coView.neighbors.get(id) ?? []),
    );
    const zscore: CooccurrenceResult = buildCooccurrence(data.train.coViewBaskets, {
        minSupport: RELATIONS.co_view.minSupport,
        scorer: "zscore",
    });
    scorers.set(
        "zscore",
        rankedListScorer((id) => zscore.neighbors.get(id) ?? []),
    );
    for (const k of [5, 10, 20, 40] as const) {
        const cache = new Map<number, Array<{ id: number }>>();
        scorers.set(
            `hybrid_k${k}`,
            rankedListScorer((id) => {
                let list = cache.get(id);
                if (!list) {
                    const built = buildProductLists({
                        productId: id,
                        support: model.coView.support.get(id) ?? 0,
                        coView: model.coView.neighbors.get(id) ?? [],
                        coCart: [],
                        coBuy: [],
                        content: contentOf(id).map((entry) => ({ ...entry, alternative: false })),
                        similarPicks: [],
                        goesWithPicks: [],
                        eligible: showable,
                        attr: (j) => model.content.similarity(id, j).attr,
                        isAlternative: () => false,
                        k,
                    });
                    list = built.find((entry) => entry.kind === "similar")?.entries ?? [];
                    cache.set(id, list);
                }
                return list;
            }),
        );
    }
    scorers.set(
        "goes_with",
        rankedListScorer((id) => model.lists.get(id)?.find((list) => list.kind === "goes_with")?.entries ?? []),
    );

    /**
     * The Phase 2 contestants (§4.8). A seed's card-level categories (the first two levels, with the
     * product's leaves' ancestors) carry its weight; a category counts once two distinct seeds touch it
     * (the raw-evidence gate). Lists come from the training data only.
     */
    const depth = (id: number) => withAncestors(id, data.parents).length - 1;
    const cardLevelOf = (productId: number): number[] => {
        const out = new Set<number>();
        for (const leaf of categoriesOf.get(productId) ?? []) {
            for (const category of withAncestors(leaf, data.parents)) if (depth(category) <= 1) out.add(category);
        }
        return [...out];
    };
    const descendantsOf = new Map<number, Set<number>>();
    for (const product of data.catalog) {
        for (const leaf of product.categories) {
            for (const category of withAncestors(leaf, data.parents)) {
                const set = descendantsOf.get(category) ?? new Set<number>();
                set.add(product.id);
                descendantsOf.set(category, set);
            }
        }
    }
    const byPopularity = (ids: Iterable<number>, rate: ReadonlyMap<number, number>) =>
        [...ids].filter((id) => showable.has(id)).sort((a, b) => (rate.get(b) ?? 0) - (rate.get(a) ?? 0) || a - b);
    /** The trend proxy: training events in the last 7 days before the split (views 1, purchases 5). */
    const recent = new Map<number, number>();
    const recentFrom = data.split.getTime() - 7 * DAY_MS;
    for (const session of data.trainSessions) {
        for (const view of session.views) {
            if (view.at.getTime() >= recentFrom) recent.set(view.productId, (recent.get(view.productId) ?? 0) + 1);
        }
    }
    for (const order of data.trainOrders) {
        if (order.at.getTime() < recentFrom) continue;
        for (const id of order.productIds) recent.set(id, (recent.get(id) ?? 0) + 5);
    }
    const profile = (seeds: ReadonlyArray<{ id: number; weight: number }>) => {
        const weight = new Map<number, number>();
        const touched = new Map<number, Set<number>>();
        for (const seed of seeds) {
            for (const category of cardLevelOf(seed.id)) {
                weight.set(category, (weight.get(category) ?? 0) + seed.weight);
                const set = touched.get(category) ?? new Set<number>();
                set.add(seed.id);
                touched.set(category, set);
            }
        }
        return [...weight]
            .filter(([category]) => (touched.get(category)?.size ?? 0) >= 2)
            .sort((a, b) => b[1] - a[1] || a[0] - b[0]);
    };
    const asScores = (list: ReadonlyArray<number>) => new Map(list.map((id, index) => [id, list.length - index]));
    const categoryLists = (
        seeds: ReadonlyArray<{ id: number; weight: number }>,
        top: number,
        rate: ReadonlyMap<number, number>,
    ) =>
        profile(seeds)
            .slice(0, top)
            .map(([category]) => byPopularity(descendantsOf.get(category) ?? [], rate));

    scorers.set("category_picks", (seeds) => asScores(categoryLists(seeds, 4, popularity).flatMap((list) => list.slice(0, 4))));
    scorers.set("popular_in_categories", (seeds) =>
        asScores(
            mergeAlternately(
                categoryLists(seeds, 2, recent).map((list, index) =>
                    list.length > 0 ? list : categoryLists(seeds, 2, popularity)[index]!,
                ),
            ),
        ),
    );
    const related = scorers.get("hybrid_k20")!;
    scorers.set("picked", (seeds) => {
        const top = profile(seeds).slice(0, 3);
        if (new Set(seeds.map((seed) => seed.id)).size < 3) return new Map();
        const w9 = [...related(seeds)].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([id]) => id);
        const popular = mergeAlternately(top.map(([category]) => byPopularity(descendantsOf.get(category) ?? [], popularity)));
        const newest = mergeAlternately(
            top.map(([category]) =>
                [...(descendantsOf.get(category) ?? [])].filter((id) => showable.has(id)).sort((a, b) => b - a),
            ),
        );
        const mix = new Map(top);
        const inProfile = (id: number) => cardLevelOf(id).find((category) => mix.has(category)) ?? null;
        return asScores(calibratedPick(sumRankNormalized([w9, popular, newest]), inProfile, mix, PICKED_MAX));
    });
    return scorers;
}

/** Distinct products of a visit in first-view order, with whether that first view came from a rec click. */
function distinctViews(session: ViewSession): Array<{ id: number; viaRec: boolean }> {
    const seen = new Set<number>();
    const out: Array<{ id: number; viaRec: boolean }> = [];
    for (const view of session.views) {
        if (seen.has(view.productId)) continue;
        seen.add(view.productId);
        out.push({ id: view.productId, viaRec: view.viaRec });
    }
    return out;
}

const recencySeeds = (ids: ReadonlyArray<number>) => ids.map((id, index) => ({ id, weight: SEED_DECAY ** index }));

/** The test queries of one task (only targets the catalog can still show count). */
export function buildQueries(task: EvalTask, data: EvalData, showable: ReadonlySet<number>): Query[] {
    const queries: Query[] = [];
    if (task === "next_view") {
        for (const session of data.testSessions) {
            const views = distinctViews(session);
            for (let t = 1; t < views.length; t += 1) {
                const target = views[t]!;
                if (target.viaRec || !showable.has(target.id)) continue;
                const history = views
                    .slice(Math.max(0, t - 3), t)
                    .map((view) => view.id)
                    .reverse();
                queries.push({ seeds: recencySeeds(history), targets: new Set([target.id]) });
            }
        }
    } else if (task === "hidden_basket") {
        for (const order of data.testOrders) {
            if (order.productIds.length < 2) continue;
            for (const hidden of order.productIds) {
                if (!showable.has(hidden)) continue;
                const rest = order.productIds.filter((id) => id !== hidden);
                queries.push({ seeds: rest.map((id) => ({ id, weight: 1 })), targets: new Set([hidden]) });
            }
        }
    } else {
        const horizonEnd = data.split.getTime() + 7 * DAY_MS;
        const historyStart = data.split.getTime() - 30 * DAY_MS;
        const history = new Map<string, Array<{ id: number; at: number }>>();
        for (const session of data.trainSessions) {
            for (const view of session.views) {
                if (view.at.getTime() < historyStart) continue;
                const list = history.get(session.visitor) ?? [];
                list.push({ id: view.productId, at: view.at.getTime() });
                history.set(session.visitor, list);
            }
        }
        const future = new Map<string, Set<number>>();
        for (const session of data.testSessions) {
            for (const view of session.views) {
                if (view.at.getTime() > horizonEnd || view.viaRec || !showable.has(view.productId)) continue;
                const set = future.get(session.visitor) ?? new Set<number>();
                set.add(view.productId);
                future.set(session.visitor, set);
            }
        }
        for (const [visitor, views] of history) {
            const targets = future.get(visitor);
            if (!targets) continue;
            views.sort((a, b) => b.at - a.at);
            const seeds: number[] = [];
            for (const view of views) {
                if (!seeds.includes(view.id)) seeds.push(view.id);
                if (seeds.length >= 5) break;
            }
            if (seeds.length < 2) continue;
            const remaining = new Set([...targets].filter((id) => !seeds.includes(id)));
            if (remaining.size > 0) queries.push({ seeds: recencySeeds(seeds), targets: remaining });
        }
    }
    return queries;
}

/** HR and NDCG@N of one ranked list against its targets. */
export function hitAndNdcg(
    list: ReadonlyArray<number>,
    targets: ReadonlySet<number>,
    n: number = TOP_N,
): { hr: number; ndcg: number } {
    let dcg = 0;
    let hit = 0;
    list.slice(0, n).forEach((id, index) => {
        if (targets.has(id)) {
            hit = 1;
            dcg += 1 / Math.log2(index + 2);
        }
    });
    let idcg = 0;
    for (let index = 0; index < Math.min(n, targets.size); index += 1) idcg += 1 / Math.log2(index + 2);
    return { hr: hit, ndcg: idcg > 0 ? dcg / idcg : 0 };
}

/** Mean with a percentile-bootstrap 95% interval (seeded, so reports are reproducible). */
export function bootstrapMean(values: ReadonlyArray<number>, samples: number = BOOTSTRAP_SAMPLES, seed = 11): Interval {
    const n = values.length;
    if (n === 0) return { value: 0, low: 0, high: 0 };
    const mean = values.reduce((sum, value) => sum + value, 0) / n;
    const random = seededRandom(seed);
    const means: number[] = [];
    for (let s = 0; s < samples; s += 1) {
        let sum = 0;
        for (let i = 0; i < n; i += 1) sum += values[Math.floor(random() * n)]!;
        means.push(sum / n);
    }
    means.sort((a, b) => a - b);
    const at = (q: number) => means[Math.min(samples - 1, Math.max(0, Math.floor(q * samples)))]!;
    return { value: mean, low: at(0.025), high: at(0.975) };
}

/** Run the harness over loaded data (pure). */
export function evaluate(
    data: EvalData,
    options: { tasks?: EvalTask[]; strategies?: EvalStrategy[]; horizonDays: number },
): EvalReport {
    const model = computeNeighborModel(data.train);
    const popularity = trainingPopularity(data);
    const showable = model.showable;
    const popularityOrder = [...showable].sort((a, b) => (popularity.get(b) ?? 0) - (popularity.get(a) ?? 0) || a - b);
    const percentile = new Map<number, number>();
    popularityOrder.forEach((id, index) =>
        percentile.set(id, popularityOrder.length > 1 ? 1 - index / (popularityOrder.length - 1) : 1),
    );
    const facts = new Map(
        data.catalog.map((product) => [
            product.id,
            { categories: product.categories, brandId: product.brands[0] ?? null, price: product.price ?? 0 },
        ]),
    );
    const scorers = buildScorers(data, model, popularity);
    const strategies = options.strategies ?? [...EVAL_STRATEGIES];
    const tasks = options.tasks ?? EVAL_TASKS;

    const rank = (scores: Map<number, number>, exclude: ReadonlySet<number>): { list: number[]; own: boolean } => {
        const own = [...scores.entries()]
            .filter(([id, score]) => score > 0 && showable.has(id) && !exclude.has(id))
            .sort((a, b) => b[1] - a[1] || (popularity.get(b[0]) ?? 0) - (popularity.get(a[0]) ?? 0) || a[0] - b[0])
            .slice(0, TOP_N)
            .map(([id]) => id);
        const list = [...own];
        for (const id of popularityOrder) {
            if (list.length >= TOP_N) break;
            if (exclude.has(id) || list.includes(id)) continue;
            list.push(id);
        }
        return { list, own: own.length > 0 };
    };

    const report: EvalReport = {
        split: data.split.toISOString(),
        horizonDays: options.horizonDays,
        catalog: { products: data.catalog.length, showable: showable.size },
        train: {
            visits: data.trainSessions.length,
            orders: data.trainOrders.length,
            pairs: { co_view: model.coView.pairsKept, co_cart: model.coCart.pairsKept, co_buy: model.coBuy.pairsKept },
        },
        tasks: [],
    };

    for (const task of tasks) {
        const queries = buildQueries(task, data, showable);
        const results: StrategyMetrics[] = [];
        for (const strategy of strategies) {
            const scorer = scorers.get(strategy)!;
            const hrs: number[] = [];
            const ndcgs: number[] = [];
            const recommended = new Set<number>();
            let popSum = 0;
            let popCount = 0;
            let diversitySum = 0;
            let diversityLists = 0;
            let ownCount = 0;
            for (const query of queries) {
                const exclude = new Set(query.seeds.map((seed) => seed.id));
                const { list, own } = rank(scorer(query.seeds), exclude);
                if (own) ownCount += 1;
                const { hr, ndcg } = hitAndNdcg(list, query.targets);
                hrs.push(hr);
                ndcgs.push(ndcg);
                for (const id of list) {
                    recommended.add(id);
                    popSum += percentile.get(id) ?? 0;
                    popCount += 1;
                }
                if (list.length >= 2) {
                    let pairs = 0;
                    let similarity = 0;
                    for (let a = 0; a < list.length; a += 1) {
                        for (let b = a + 1; b < list.length; b += 1) {
                            const fa = facts.get(list[a]!);
                            const fb = facts.get(list[b]!);
                            if (!fa || !fb) continue;
                            similarity += diversitySimilarity(fa, fb, data.parents);
                            pairs += 1;
                        }
                    }
                    if (pairs > 0) {
                        diversitySum += 1 - similarity / pairs;
                        diversityLists += 1;
                    }
                }
            }
            results.push({
                strategy,
                events: queries.length,
                belowMinimum: queries.length < MIN_TEST_EVENTS,
                hr: bootstrapMean(hrs),
                ndcg: bootstrapMean(ndcgs),
                coverage: showable.size > 0 ? recommended.size / showable.size : 0,
                popularityBias: popCount > 0 ? popSum / popCount : 0,
                diversity: diversityLists > 0 ? diversitySum / diversityLists : 0,
                ownShare: queries.length > 0 ? ownCount / queries.length : 0,
            });
        }
        report.tasks.push({ task, results });
    }
    return report;
}

/** Load the harness data of the current shop (RLS-scoped): train up to `split`, test the next `horizonDays`. */
export async function loadEvalData(split: Date, horizonDays: number): Promise<EvalData> {
    const { loadNeighborInputs } = await import("#services/recs/neighbors");
    const train = await loadNeighborInputs(split);
    const end = new Date(split.getTime() + horizonDays * DAY_MS);
    const after = new Date(split.getTime() + 1);
    const trainSessions = await loadViewSessions({ from: new Date(split.getTime() - 90 * DAY_MS), to: split });
    const trainOrders = await loadOrders({ from: new Date(split.getTime() - 90 * DAY_MS), to: split });
    return {
        catalog: train.catalog,
        parents: train.parents,
        train,
        trainSessions,
        trainOrders,
        testSessions: await loadViewSessions({ from: after, to: end }),
        testOrders: await loadOrders({ from: after, to: end }),
        split,
    };
}

const pct = (value: number) => `${(value * 100).toFixed(1)}%`;
const interval = (i: Interval) => `${i.value.toFixed(3)} [${i.low.toFixed(3)}–${i.high.toFixed(3)}]`;

/** The report as a markdown table per task. */
export function reportMarkdown(report: EvalReport, shop: string): string {
    const lines: string[] = [
        `# Recommendations offline evaluation — ${shop}`,
        "",
        `Split ${report.split}, horizon ${report.horizonDays} days. Catalog ${report.catalog.products} products (${report.catalog.showable} showable). ` +
            `Training: ${report.train.visits} visits, ${report.train.orders} orders; gated pairs co_view ${report.train.pairs.co_view}, ` +
            `co_cart ${report.train.pairs.co_cart}, co_buy ${report.train.pairs.co_buy}.`,
        "",
        `Metrics @${TOP_N}, full-catalog ranking, bootstrap 95% intervals. Rows marked * have fewer than ${MIN_TEST_EVENTS} test events and are not averaged into a tier.`,
    ];
    for (const { task, results } of report.tasks) {
        lines.push(
            "",
            `## ${task}`,
            "",
            "| Strategy | Events | HR@10 | NDCG@10 | Own list | Coverage | Popularity pct | Diversity |",
            "|---|---|---|---|---|---|---|---|",
        );
        for (const r of results) {
            lines.push(
                `| ${r.strategy}${r.belowMinimum ? " *" : ""} | ${r.events} | ${interval(r.hr)} | ${interval(r.ndcg)} | ${pct(r.ownShare)} | ${pct(r.coverage)} | ${pct(r.popularityBias)} | ${r.diversity.toFixed(3)} |`,
            );
        }
    }
    return `${lines.join("\n")}\n`;
}
