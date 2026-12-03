import type { RecReason } from "#services/recs/codes";

/**
 * "Deals for you" (W8), Phase 0: the deals band's personal order (`docs/recommendations.md` §3.4,
 * §4.8, §4.9; D12, PR-10). Pure: the caller loads the band's pool, the visitor's seeds and the
 * affinity of each pool item; this module ranks.
 *
 * It only re-ranks the shop's public discounts: nobody gets a personal price. The pool is the band's
 * own (the curated deals when the band is curated, else the shop's on-sale products), and only items
 * whose discount holds against the 30-day lowest price take part in the personal order.
 *
 * ```
 * drop(d)      = the shopper viewed d, and it got cheaper since (its discount began or deepened)
 * seen_deal(d) = the shopper viewed d, and it is not cheaper since          at most 2 per list; none when W4 shows d
 * aff(d)       = a(c*) / max a(c)   (§4.7; 0 without category evidence)
 * q(d)         = 0.35 · rank(disc) + 0.35 · rank(pop) + 0.30 · ends_soon(d)
 * rel(d)       = 1 if drop | 0.5 + 0.5 · aff if seen_deal | 0.4 · aff otherwise    (Phase 0: no neighbour lists)
 * score(d)     = 0.7 · rel(d) + 0.3 · q(d)  for rel > 0
 * ```
 *
 * Relevant items go first (price drops, then the rest through the diversity re-ranker); the rest of
 * the pool fills the list (curated deals keep the merchant's order, on-sale items go by q), then the
 * band's remaining public items, so the personal list has the fallback's size. The personal title
 * needs at least {@link MIN_RELEVANT} relevant items.
 */

/** The personal title needs this many relevant items (§4.8). */
export const MIN_RELEVANT = 4;
/** Already-discounted items the shopper saw count at most this often (§4.8). */
export const MAX_SEEN_DEALS = 2;
/** MMR's relevance weight λ (§4.9). */
export const MMR_LAMBDA = 0.7;
/** A deal or sale ending within this window, or a cap with less than this share left, ends soon (§4.8). */
export const ENDS_SOON_MS = 24 * 3_600_000;
export const ENDS_SOON_CAP_SHARE = 0.2;

/** One item of the band's pool, in the band's own order. Prices in minor units. */
export interface PoolItem {
    id: number;
    /** The product's own (leaf) categories. */
    categories: number[];
    brandId: number | null;
    price: number;
    /** The honest discount against the 30-day reference (0–1). */
    discount: number;
    /** Whether the discount holds (≥ 5%, no regular-price raise): only these are ranked. */
    qualifies: boolean;
    /** When the current discount began; `null` when unknown (running since before the history). */
    startedAt: Date | null;
    /** The deal's or sale's real deadline, if any. */
    endsAt: Date | null;
    /** The share of a capped deal still left (0–1), `null` without a cap. */
    capLeft: number | null;
    /** Decayed popularity (`product_stats.pop`). */
    pop: number;
}

export interface DealsForYouInput {
    pool: ReadonlyArray<PoolItem>;
    /** The band shows the merchant's curated deals (their order is kept for the filler). */
    curated: boolean;
    /** The shopper's last view of each viewed product. */
    viewedAt: ReadonlyMap<number, Date>;
    /** The product's effective price when the shopper last viewed it; missing / `null` = unknown. */
    priceAtView: ReadonlyMap<number, number | null>;
    /** aff(d) per pool item, with the category behind it. */
    affinity: ReadonlyMap<number, { score: number; categoryId: number | null }>;
    /** Leaf → parent, for the diversity re-ranker's "same parent" similarity. */
    parents: ReadonlyMap<number, number | null>;
    /** Never shown: items in the cart, bought in the last 60 days. */
    excluded: ReadonlySet<number>;
    /** Items the page's "recently viewed" rail (W4) shows: no seen-deal boost for them. */
    shownByRecent: ReadonlySet<number>;
    /** How many items the band shows. */
    count: number;
    now: Date;
}

export interface RankedDeal {
    id: number;
    reasons: RecReason[];
    /** The category behind an `in_category` reason. */
    categoryId: number | null;
    relevant: boolean;
}

export interface DealsForYouResult {
    items: RankedDeal[];
    /** Relevant items in the list. */
    relevant: number;
    /** Enough relevant items for the personal title (the visitor is eligible). */
    personal: boolean;
}

/** Percentile rank in [0, 1] (ties share their average rank; a single value ranks 1). */
export function percentileRanks(values: ReadonlyArray<number>): number[] {
    const n = values.length;
    if (n === 0) return [];
    if (n === 1) return [1];
    const order = values.map((value, index) => ({ value, index })).sort((a, b) => a.value - b.value);
    const ranks: number[] = Array.from({ length: n }, () => 0);
    let start = 0;
    while (start < n) {
        let end = start;
        while (end + 1 < n && order[end + 1]!.value === order[start]!.value) end += 1;
        const average = (start + end) / 2 / (n - 1);
        for (let i = start; i <= end; i += 1) ranks[order[i]!.index] = average;
        start = end + 1;
    }
    return ranks;
}

/** ends_soon(d): a real deadline within 24 h, or a real cap with < 20% left. */
export function endsSoon(item: Pick<PoolItem, "endsAt" | "capLeft">, now: Date): boolean {
    if (item.endsAt && item.endsAt.getTime() > now.getTime() && item.endsAt.getTime() - now.getTime() <= ENDS_SOON_MS) {
        return true;
    }
    return item.capLeft !== null && item.capLeft < ENDS_SOON_CAP_SHARE;
}

/**
 * The diversity similarity (§4.9): 1 for a shared leaf category, 0.5 for a shared parent, 0.3 for the
 * same brand or a price within ±20%; the max applies.
 */
export function diversitySimilarity(a: PoolItem, b: PoolItem, parents: ReadonlyMap<number, number | null>): number {
    if (a.categories.some((category) => b.categories.includes(category))) return 1;
    const parentsOf = (item: PoolItem) =>
        new Set(item.categories.map((category) => parents.get(category) ?? null).filter((p) => p !== null));
    const pa = parentsOf(a);
    let similarity = 0;
    for (const parent of parentsOf(b)) if (pa.has(parent)) similarity = 0.5;
    if (a.brandId !== null && a.brandId === b.brandId) similarity = Math.max(similarity, 0.3);
    const high = Math.max(a.price, b.price);
    if (high > 0 && Math.abs(a.price - b.price) <= 0.2 * high) similarity = Math.max(similarity, 0.3);
    return similarity;
}

interface Scored {
    item: PoolItem;
    rel: number;
    score: number;
    q: number;
    drop: boolean;
    seen: boolean;
    affCategory: number | null;
}

/**
 * Maximal Marginal Relevance over the relevant items, with the hard caps (§4.9) when the candidates
 * span at least 3 categories (at most 2 per leaf category, at most half the list from one category)
 * and the brand cap (2 per 8 slots) when they span at least 3 brands. Capped-out items are returned
 * separately so the caller can still use them as filler.
 */
function diversify(
    candidates: Scored[],
    parents: ReadonlyMap<number, number | null>,
    count: number,
): { picked: Scored[]; left: Scored[] } {
    const categories = new Set(candidates.flatMap((entry) => entry.item.categories));
    const brands = new Set(candidates.map((entry) => entry.item.brandId).filter((brand) => brand !== null));
    const categoryCaps = categories.size >= 3;
    const brandCap = brands.size >= 3 ? 2 * Math.max(1, Math.ceil(count / 8)) : Number.POSITIVE_INFINITY;
    const perLeaf = new Map<number, number>();
    const perBrand = new Map<number, number>();
    const picked: Scored[] = [];
    const left: Scored[] = [];
    const pool = [...candidates];

    const blocked = (entry: Scored): boolean => {
        if (entry.item.brandId !== null && (perBrand.get(entry.item.brandId) ?? 0) >= brandCap) return true;
        if (!categoryCaps) return false;
        return entry.item.categories.some(
            (category) => (perLeaf.get(category) ?? 0) >= Math.min(2, Math.max(1, Math.floor(count / 2))),
        );
    };

    while (pool.length > 0 && picked.length < count) {
        let bestIndex = -1;
        let bestValue = Number.NEGATIVE_INFINITY;
        for (let index = 0; index < pool.length; index += 1) {
            const entry = pool[index]!;
            if (blocked(entry)) continue;
            const redundancy = picked.reduce(
                (max, chosen) => Math.max(max, diversitySimilarity(entry.item, chosen.item, parents)),
                0,
            );
            const value = MMR_LAMBDA * entry.score - (1 - MMR_LAMBDA) * redundancy;
            if (value > bestValue) {
                bestValue = value;
                bestIndex = index;
            }
        }
        if (bestIndex < 0) break;
        const [chosen] = pool.splice(bestIndex, 1);
        picked.push(chosen!);
        for (const category of chosen!.item.categories) perLeaf.set(category, (perLeaf.get(category) ?? 0) + 1);
        if (chosen!.item.brandId !== null) perBrand.set(chosen!.item.brandId, (perBrand.get(chosen!.item.brandId) ?? 0) + 1);
    }
    left.push(...pool);
    return { picked, left };
}

function reasonsOf(entry: Scored): RecReason[] {
    if (entry.drop) return ["viewed", "price_drop"];
    if (entry.seen && entry.rel > 0) return entry.affCategory !== null ? ["viewed", "in_category"] : ["viewed"];
    if (entry.rel > 0) return ["in_category"];
    return ["on_sale"];
}

/** Rank the band for one visitor (see the module comment). */
export function rankDealsForYou(input: DealsForYouInput): DealsForYouResult {
    const count = Math.max(0, input.count);
    const eligible = input.pool.filter((item) => item.qualifies && !input.excluded.has(item.id));
    const discRanks = percentileRanks(eligible.map((item) => item.discount));
    const popRanks = percentileRanks(eligible.map((item) => item.pop));

    const scored: Scored[] = eligible.map((item, index) => {
        const q = 0.35 * discRanks[index]! + 0.35 * popRanks[index]! + 0.3 * (endsSoon(item, input.now) ? 1 : 0);
        const seenAt = input.viewedAt.get(item.id) ?? null;
        const before = input.priceAtView.get(item.id) ?? null;
        const drop =
            seenAt !== null &&
            ((item.startedAt !== null && item.startedAt.getTime() > seenAt.getTime()) ||
                (before !== null && before > item.price));
        const aff = input.affinity.get(item.id) ?? { score: 0, categoryId: null };
        return { item, rel: 0, score: 0, q, drop, seen: seenAt !== null, affCategory: aff.score > 0 ? aff.categoryId : null };
    });

    /** Seen deals: the most recently viewed first, at most two, never one W4 already shows. */
    const seenDeals = scored
        .filter((entry) => entry.seen && !entry.drop && !input.shownByRecent.has(entry.item.id))
        .sort((a, b) => input.viewedAt.get(b.item.id)!.getTime() - input.viewedAt.get(a.item.id)!.getTime())
        .slice(0, MAX_SEEN_DEALS);
    const boosted = new Set(seenDeals.map((entry) => entry.item.id));

    for (const entry of scored) {
        const aff = input.affinity.get(entry.item.id)?.score ?? 0;
        if (entry.drop) entry.rel = 1;
        else if (boosted.has(entry.item.id)) entry.rel = 0.5 + 0.5 * aff;
        else entry.rel = 0.4 * aff;
        entry.score = entry.rel > 0 ? 0.7 * entry.rel + 0.3 * entry.q : 0;
    }

    const drops = scored.filter((entry) => entry.drop).sort((a, b) => b.score - a.score || a.item.id - b.item.id);
    const others = scored
        .filter((entry) => !entry.drop && entry.rel > 0)
        .sort((a, b) => b.score - a.score || a.item.id - b.item.id);
    const { picked, left } = diversify(others, input.parents, Math.max(0, count - drops.length));
    const relevantList = [...drops, ...picked].slice(0, count);
    const chosen = new Set(relevantList.map((entry) => entry.item.id));

    const rest = scored.filter((entry) => !chosen.has(entry.item.id));
    if (!input.curated) rest.sort((a, b) => b.q - a.q || a.item.id - b.item.id);
    for (const entry of left) entry.rel = 0;

    const items: RankedDeal[] = relevantList.map((entry) => ({
        id: entry.item.id,
        reasons: reasonsOf(entry),
        categoryId: entry.drop || entry.affCategory === null ? null : entry.affCategory,
        relevant: true,
    }));
    for (const entry of rest) {
        if (items.length >= count) break;
        items.push({ id: entry.item.id, reasons: ["on_sale"], categoryId: null, relevant: false });
        chosen.add(entry.item.id);
    }
    /** The band's remaining public items (not honest deals by our check, but the fallback shows them too). */
    for (const item of input.pool) {
        if (items.length >= count) break;
        if (chosen.has(item.id) || input.excluded.has(item.id)) continue;
        items.push({ id: item.id, reasons: ["on_sale"], categoryId: null, relevant: false });
        chosen.add(item.id);
    }

    const relevant = relevantList.length;
    return { items, relevant, personal: relevant >= MIN_RELEVANT };
}
