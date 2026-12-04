import { positionRank } from "#services/recs/blend";
import { percentileRanks } from "#services/recs/deals_for_you";
import { type CategoryAffinity, type CategoryFacts, MIN_CATEGORY_LISTING, withAncestors } from "#services/recs/profile";

/**
 * The Phase 1 personal widgets' scorers (`docs/recommendations.md` §3.4 W5, W6, W9; §4.8). Pure: the
 * caller loads the seeds, the seeds' stored "similar" lists and the shop's category facts; nothing
 * here touches the database.
 *
 * ```
 * similar(s, j) = rank of j in s's stored similar list: 1 − (r − 1) / 30, else 0
 * nbr(j)        = max over seeds s of ρ^(r_s − 1) · similar(s, j)        r_s = the seed's recency rank, ρ = 0.7
 * W9 score(j)   = Σ_{t = 1..5} ρ^(t − 1) · similar(s_t, j)               s_1 = the most recent view
 * ```
 */

/** The recency decay ρ of a seed's contribution (§4.8). */
export const RECENCY_DECAY = 0.7;
/** W9 reads the neighbour lists of this many of the newest views (§3.4). */
export const RELATED_SEEDS = 5;
/** W9 needs at least this many items (§4.8). */
export const RELATED_MIN = 6;
/** One seed counts as dominant ("Because you viewed X") when it carries this share of the shown list's score. */
export const DOMINANT_SHARE = 0.7;
/** Keep shopping (W5) reads views from the last 14 days (§3.4). */
export const KEEP_SHOPPING_DAYS = 14;
/** ... and needs at least this many distinct viewed products in the category that were not bought. */
export const KEEP_SHOPPING_MIN = 2;
/** A category's card shows sub-category tiles only with this many qualifying children (§3.4 W6). */
export const SUBCATEGORY_TILES = 4;
/** A card's tiles (the 2×2 offer card). */
export const CARD_TILES = 4;
/** A category bought from in this window gets no card (§4.8). */
export const CARD_PURCHASE_DAYS = 30;

const DAY_MS = 86_400_000;

/** Seeds' stored similar lists: seed id → neighbour ids in list order. */
export type SimilarLists = ReadonlyMap<number, ReadonlyArray<number>>;

/** similar(s, j) for every neighbour of one list. */
function listRanks(list: ReadonlyArray<number>): Map<number, number> {
    const ranks = new Map<number, number>();
    list.forEach((id, index) => {
        if (!ranks.has(id)) ranks.set(id, positionRank(index + 1));
    });
    return ranks;
}

/**
 * nbr(j) = max over seeds of ρ^(r − 1) · similar(s, j), for every product some seed's list names.
 * `seeds` is in recency order (the newest first); seeds themselves get no score.
 */
export function neighborRelevance(seeds: ReadonlyArray<number>, lists: SimilarLists): Map<number, number> {
    const result = new Map<number, number>();
    const own = new Set(seeds);
    seeds.forEach((seed, index) => {
        const weight = RECENCY_DECAY ** index;
        for (const [id, rank] of listRanks(lists.get(seed) ?? [])) {
            if (own.has(id)) continue;
            const value = weight * rank;
            if (value > (result.get(id) ?? 0)) result.set(id, value);
        }
    });
    return result;
}

export interface RelatedCandidate {
    id: number;
    score: number;
    /** Each seed's part of the score. */
    bySeed: Map<number, number>;
}

/** W9's candidates (§4.8): Σ over the newest {@link RELATED_SEEDS} seeds, best first (ties by id). */
export function scoreRelatedViewed(seeds: ReadonlyArray<number>, lists: SimilarLists): RelatedCandidate[] {
    const used = seeds.slice(0, RELATED_SEEDS);
    const own = new Set(used);
    const byId = new Map<number, RelatedCandidate>();
    used.forEach((seed, index) => {
        const weight = RECENCY_DECAY ** index;
        for (const [id, rank] of listRanks(lists.get(seed) ?? [])) {
            if (own.has(id)) continue;
            const entry = byId.get(id) ?? { id, score: 0, bySeed: new Map<number, number>() };
            entry.score += weight * rank;
            entry.bySeed.set(seed, (entry.bySeed.get(seed) ?? 0) + weight * rank);
            byId.set(id, entry);
        }
    });
    return [...byId.values()].sort((a, b) => b.score - a.score || a.id - b.id);
}

/**
 * The seed behind the single-seed title ("Because you viewed X"): the one carrying at least
 * {@link DOMINANT_SHARE} of the shown items' score, else `null`.
 */
export function dominantSeed(shown: ReadonlyArray<number>, candidates: ReadonlyArray<RelatedCandidate>): number | null {
    const byId = new Map(candidates.map((candidate) => [candidate.id, candidate]));
    const totals = new Map<number, number>();
    let total = 0;
    for (const id of shown) {
        const candidate = byId.get(id);
        if (!candidate) continue;
        for (const [seed, value] of candidate.bySeed) {
            totals.set(seed, (totals.get(seed) ?? 0) + value);
            total += value;
        }
    }
    if (total <= 0) return null;
    let best: { seed: number; value: number } | null = null;
    for (const [seed, value] of totals) if (!best || value > best.value) best = { seed, value };
    return best && best.value / total >= DOMINANT_SHARE ? best.seed : null;
}

/** A category's depth (0 for a root). */
export function categoryDepth(categoryId: number, parents: ReadonlyMap<number, number | null>): number {
    return withAncestors(categoryId, parents).length - 1;
}

/** Children of every category (from the parent map). */
export function childrenOf(parents: ReadonlyMap<number, number | null>): Map<number, number[]> {
    const children = new Map<number, number[]>();
    for (const [id, parent] of parents) {
        if (parent === null) continue;
        const list = children.get(parent) ?? [];
        list.push(id);
        children.set(parent, list);
    }
    for (const list of children.values()) list.sort((a, b) => a - b);
    return children;
}

/** Whether one category is the other or an ancestor of it. */
function related(a: number, b: number, parents: ReadonlyMap<number, number | null>): boolean {
    return withAncestors(a, parents).includes(b) || withAncestors(b, parents).includes(a);
}

/**
 * Step 1 of the category cards (§4.8): eligible card-level categories (the first two levels of the
 * tree) by a(c), skipping a category the visitor bought from in the last 30 days and any ancestor or
 * descendant of one already picked. Ties: higher lift a(c) / p(c), then the lower id.
 */
export function rankCardCategories(
    affinity: ReadonlyMap<number, CategoryAffinity>,
    facts: CategoryFacts,
    boughtIn: ReadonlySet<number>,
    limit: number,
): number[] {
    const prior = (id: number) =>
        Math.max(
            facts.viewShare
                ? 0.5 * (facts.viewShare.get(id) ?? 0) + 0.5 * (facts.productShare.get(id) ?? 0)
                : (facts.productShare.get(id) ?? 0),
            1e-9,
        );
    const ranked = [...affinity]
        .filter(([id, value]) => value.eligible && categoryDepth(id, facts.parents) <= 1 && !boughtIn.has(id))
        .sort((a, b) => b[1].a - a[1].a || b[1].a / prior(b[0]) - a[1].a / prior(a[0]) || a[0] - b[0]);
    const picked: number[] = [];
    for (const [id] of ranked) {
        if (picked.length >= limit) break;
        if (picked.some((other) => related(id, other, facts.parents))) continue;
        picked.push(id);
    }
    return picked;
}

/** Every category a product set touches, with ancestors (for "bought from this category"). */
export function categoriesOf(
    productIds: Iterable<number>,
    productCategories: ReadonlyMap<number, ReadonlyArray<number>>,
    parents: ReadonlyMap<number, number | null>,
): Set<number> {
    const result = new Set<number>();
    for (const id of productIds) {
        for (const leaf of productCategories.get(id) ?? [])
            for (const category of withAncestors(leaf, parents)) result.add(category);
    }
    return result;
}

/**
 * Keep shopping for {category} (W5, §4.8): the products the visitor viewed under the category in the
 * last 14 days and did not buy, newest first; `null` below {@link KEEP_SHOPPING_MIN}.
 */
export function keepShoppingProducts(
    categoryId: number,
    viewed: ReadonlyArray<{ id: number; at: Date }>,
    productCategories: ReadonlyMap<number, ReadonlyArray<number>>,
    parents: ReadonlyMap<number, number | null>,
    purchased: ReadonlySet<number>,
    now: Date,
): number[] | null {
    const since = now.getTime() - KEEP_SHOPPING_DAYS * DAY_MS;
    const ids: number[] = [];
    for (const entry of [...viewed].sort((a, b) => b.at.getTime() - a.at.getTime())) {
        if (entry.at.getTime() < since || purchased.has(entry.id) || ids.includes(entry.id)) continue;
        const inside = (productCategories.get(entry.id) ?? []).some((leaf) => withAncestors(leaf, parents).includes(categoryId));
        if (inside) ids.push(entry.id);
    }
    return ids.length >= KEEP_SHOPPING_MIN ? ids : null;
}

/**
 * Sub-category tiles (W6, §3.4): when the category has at least 4 children whose own listing holds
 * 8+ sellable products, the 4 children the visitor engaged with most (a(child) where D ≥ 1), then the
 * shop's most popular; `null` otherwise (the card shows product tiles).
 */
export function subcategoryTiles(
    categoryId: number,
    children: ReadonlyMap<number, ReadonlyArray<number>>,
    facts: CategoryFacts,
    affinity: ReadonlyMap<number, CategoryAffinity>,
): number[] | null {
    const qualifying = (children.get(categoryId) ?? []).filter((id) => (facts.ownSellable.get(id) ?? 0) >= MIN_CATEGORY_LISTING);
    if (qualifying.length < SUBCATEGORY_TILES) return null;
    const share = (id: number) => (facts.viewShare ? (facts.viewShare.get(id) ?? 0) : (facts.productShare.get(id) ?? 0));
    const engaged = (id: number) => {
        const value = affinity.get(id);
        return value && value.evidence >= 1 ? value.a : 0;
    };
    return [...qualifying].sort((a, b) => engaged(b) - engaged(a) || share(b) - share(a) || a - b).slice(0, SUBCATEGORY_TILES);
}

export interface PickCandidate {
    id: number;
    pop: number;
    onSale: boolean;
}

/**
 * Product tiles (W6, §4.8): the category's best by `0.6 · rank(pop) + 0.4 · nbr(p)`, on-sale first,
 * as today's offer cards already order them.
 */
export function rankPickProducts(
    candidates: ReadonlyArray<PickCandidate>,
    neighbor: ReadonlyMap<number, number>,
    count: number = CARD_TILES,
): number[] {
    const ranks = percentileRanks(candidates.map((candidate) => candidate.pop));
    const scored = candidates.map((candidate, index) => ({
        candidate,
        score: 0.6 * ranks[index]! + 0.4 * (neighbor.get(candidate.id) ?? 0),
    }));
    scored.sort((a, b) => b.score - a.score || a.candidate.id - b.candidate.id);
    const top = scored.slice(0, count).map((entry) => entry.candidate);
    return [...top.filter((candidate) => candidate.onSale), ...top.filter((candidate) => !candidate.onSale)].map(
        (candidate) => candidate.id,
    );
}
