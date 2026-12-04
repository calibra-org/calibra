import { positionRank } from "#services/recs/blend";
import { percentileRanks } from "#services/recs/deals_for_you";
import { AFFINITY_ALPHA, type CategoryAffinity, MIN_CATEGORY_EVIDENCE, type Seed, seedWeight } from "#services/recs/profile";

/**
 * The Phase 2 personal widgets' scorers (`docs/recommendations.md` §3.4 W7, W10, W11, W13, W19; §4.1,
 * §4.7, §4.8). Pure: the caller loads the facts; nothing here touches the database.
 *
 * - **W7 price band** (`priceBandPlan`): personalization only picks the category; the threshold is the
 *   merchant's, else the category's median price, rounded UP to two significant digits of the display
 *   currency, and every tile really is at or under it. The shopper's own price level is never an input.
 * - **W10 popular in your categories** (`mergeAlternately`): the top two categories' trending (T0:
 *   popular) lists, taken in turns.
 * - **W11 picked for you** (`sumRankNormalized`, `mixMatchedPick`): several sources rank-normalized and
 *   summed, then a category mix that follows the profile's, so a lesser interest is not crowded out.
 * - **W13 for your next order** (`complementScores`): the just-bought items' goes-with lists.
 * - **W19 shortcuts** (`brandAffinity`, `rankShortcuts`): child categories and brands of the listing's
 *   category with D ≥ 2, ranked by a(·) / b(·), 2 of each, only where the filtered listing has 4+ items.
 */

/** W7 needs this price spread (p90 / p10) among the category's sellable products (§4.1). */
export const PRICE_BAND_SPREAD = 2.5;
/** ... and at least this many sellable products at or under the threshold. */
export const PRICE_BAND_MIN_ITEMS = 6;
/** W10 needs at least this many items (§4.1). */
export const POPULAR_IN_MIN = 6;
/** W11 needs this many distinct products with real evidence ... */
export const PICKED_MIN_EVIDENCE = 3;
/** ... and at least this many items after the filters. */
export const PICKED_MIN = 8;
/** W11 is capped: never an endless feed (§8.1). */
export const PICKED_MAX = 24;
/** W13 shows complements only from this many (otherwise it falls back). */
export const NEXT_ORDER_MIN = 4;
/** A W19 chip needs this many sellable products in its filtered listing. */
export const SHORTCUT_MIN_ITEMS = 4;
/** W19 keeps up to this many chips of each kind. */
export const SHORTCUTS_PER_KIND = 2;

/** Round a positive amount UP to two significant digits (12_345 → 13_000; 980 → 980; 1_001 → 1_100). */
export function roundUpTwoSignificant(value: number): number {
    if (!Number.isFinite(value) || value <= 0) return 0;
    const magnitude = 10 ** Math.max(0, Math.floor(Math.log10(value)) - 1);
    return Math.ceil(value / magnitude - 1e-9) * magnitude;
}

/** The nearest-rank percentile q (0–1) of sorted values. */
export function percentile(sorted: ReadonlyArray<number>, q: number): number {
    if (sorted.length === 0) return 0;
    const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
    return sorted[index]!;
}

/** The median of sorted values (the lower middle of an even count: a real price of the category). */
export function median(sorted: ReadonlyArray<number>): number {
    if (sorted.length === 0) return 0;
    return sorted[Math.floor((sorted.length - 1) / 2)]!;
}

export interface PriceBandSettings {
    /** The merchant's threshold in Rial minor units, or `null` (the median). */
    threshold: number | null;
    /** The merchant's per-category switch (default on). */
    enabled: boolean;
}

export interface PriceBandPlan {
    /** T* in Rial minor units: a round number of the display currency. */
    threshold: number;
    /** Sellable products at or under it. */
    under: number;
}

/**
 * W7's eligibility and threshold for one category (§4.8), from the current prices (minor units) of the
 * sellable products in its own listing. `null` when the merchant switched it off, the spread is under
 * {@link PRICE_BAND_SPREAD}, or fewer than {@link PRICE_BAND_MIN_ITEMS} products sit at or under T*.
 * `baseRatio` is the display currency's minor units per major unit (Toman: 10), so T* is round where
 * the shopper reads it.
 */
export function priceBandPlan(
    prices: ReadonlyArray<number>,
    settings: PriceBandSettings,
    baseRatio: number,
): PriceBandPlan | null {
    if (!settings.enabled) return null;
    const sorted = prices.filter((price) => Number.isFinite(price) && price > 0).sort((a, b) => a - b);
    if (sorted.length < PRICE_BAND_MIN_ITEMS) return null;
    const p10 = percentile(sorted, 0.1);
    const p90 = percentile(sorted, 0.9);
    if (p10 <= 0 || p90 / p10 < PRICE_BAND_SPREAD) return null;
    const ratio = baseRatio > 0 ? baseRatio : 1;
    const raw = settings.threshold ?? median(sorted);
    const threshold = roundUpTwoSignificant(raw / ratio) * ratio;
    const under = sorted.filter((price) => price <= threshold).length;
    return under >= PRICE_BAND_MIN_ITEMS ? { threshold, under } : null;
}

/** Lists taken in turns (W10: the top two categories' lists), each id once. */
export function mergeAlternately(lists: ReadonlyArray<ReadonlyArray<number>>): number[] {
    const out: number[] = [];
    const seen = new Set<number>();
    const longest = Math.max(0, ...lists.map((list) => list.length));
    for (let index = 0; index < longest; index += 1) {
        for (const list of lists) {
            const id = list[index];
            if (id === undefined || seen.has(id)) continue;
            seen.add(id);
            out.push(id);
        }
    }
    return out;
}

/**
 * W11 step 2: each source rank-normalized (`1 − (r − 1) / K` with K = 30, the list depth) and summed.
 * Best first, ties by id.
 */
export function sumRankNormalized(sources: ReadonlyArray<ReadonlyArray<number>>): Array<{ id: number; score: number }> {
    const scores = new Map<number, number>();
    for (const source of sources) {
        const seen = new Set<number>();
        source.forEach((id, index) => {
            if (seen.has(id)) return;
            seen.add(id);
            scores.set(id, (scores.get(id) ?? 0) + positionRank(index + 1));
        });
    }
    return [...scores].map(([id, score]) => ({ id, score })).sort((a, b) => b.score - a.score || a.id - b.id);
}

/**
 * W11 step 3, matching the profile's mix (Steck 2018, "calibrated recommendations"): fill `count` slots so the share of each profile category follows
 * the profile's mix (70% shoes / 30% bags → about 70/30). Each category gets `round(share · count)`
 * slots, filled by score; slots no category can fill go to the best remaining items. `categoryOf` maps
 * a candidate to its profile category (`null`: outside every profile category).
 */
export function mixMatchedPick(
    scored: ReadonlyArray<{ id: number; score: number }>,
    categoryOf: (id: number) => number | null,
    mix: ReadonlyMap<number, number>,
    count: number,
): number[] {
    const total = [...mix.values()].reduce((sum, value) => sum + Math.max(0, value), 0);
    const quota = new Map<number, number>();
    if (total > 0) for (const [category, share] of mix) quota.set(category, Math.round((Math.max(0, share) / total) * count));
    const picked: number[] = [];
    const taken = new Set<number>();
    for (const entry of scored) {
        if (picked.length >= count) break;
        const category = categoryOf(entry.id);
        if (category === null) continue;
        const left = quota.get(category) ?? 0;
        if (left <= 0) continue;
        quota.set(category, left - 1);
        picked.push(entry.id);
        taken.add(entry.id);
    }
    for (const entry of scored) {
        if (picked.length >= count) break;
        if (taken.has(entry.id)) continue;
        picked.push(entry.id);
        taken.add(entry.id);
    }
    /** Keep the score order on screen: calibration decides WHAT is shown, not where. */
    const order = new Map(scored.map((entry, index) => [entry.id, index]));
    return picked.sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
}

/**
 * W13 (§3.4): complements of the just-bought items, `Σ_anchor complement(anchor, j)` with each list
 * rank-normalized (merchant cross-sells lead their list). Anchors themselves never score.
 */
export function complementScores(
    anchors: ReadonlyArray<number>,
    lists: ReadonlyMap<number, ReadonlyArray<number>>,
): Array<{ id: number; score: number }> {
    const own = new Set(anchors);
    const scores = new Map<number, number>();
    for (const anchor of anchors) {
        (lists.get(anchor) ?? []).forEach((id, index) => {
            if (own.has(id)) return;
            scores.set(id, (scores.get(id) ?? 0) + positionRank(index + 1));
        });
    }
    return [...scores].map(([id, score]) => ({ id, score })).sort((a, b) => b.score - a.score || a.id - b.id);
}

export interface BrandAffinity {
    b: number;
    /** Raw evidence: distinct products viewed + 2 · [any cart, wishlist or alert] with the brand. */
    evidence: number;
}

/**
 * Brand affinity b(·), computed like a(c) (§4.7): the seeds' decayed weight per brand, smoothed toward
 * each brand's share of the shop's products (`share`, floor 0.2 / K). `seeds` should already be the ones
 * inside the listing's category (W19 asks about this category's brands).
 */
export function brandAffinity(
    seeds: ReadonlyArray<Seed>,
    brandsOf: ReadonlyMap<number, ReadonlyArray<number>>,
    share: ReadonlyMap<number, number>,
    now: Date,
): Map<number, BrandAffinity> {
    const weightBy = new Map<number, number>();
    const viewed = new Map<number, Set<number>>();
    const intent = new Set<number>();
    let total = 0;
    for (const seed of seeds) {
        const weight = seedWeight(seed, now);
        total += weight;
        const brands = brandsOf.get(seed.productId) ?? [];
        if (brands.length === 0) continue;
        for (const brand of brands) {
            weightBy.set(brand, (weightBy.get(brand) ?? 0) + weight / brands.length);
            if (seed.kind === "view") {
                const set = viewed.get(brand) ?? new Set<number>();
                set.add(seed.productId);
                viewed.set(brand, set);
            } else if (seed.kind === "cart" || seed.kind === "wishlist" || seed.kind === "alert") {
                intent.add(brand);
            }
        }
    }
    const floor = 0.2 / Math.max(1, share.size);
    const out = new Map<number, BrandAffinity>();
    for (const [brand, weight] of weightBy) {
        const prior = Math.max(share.get(brand) ?? 0, floor);
        out.set(brand, {
            b: (weight + AFFINITY_ALPHA * prior) / (total + AFFINITY_ALPHA),
            evidence: (viewed.get(brand)?.size ?? 0) + (intent.has(brand) ? 2 : 0),
        });
    }
    return out;
}

export interface ShortcutCandidate {
    id: number;
    /** Sellable products in the filtered listing (the child's own listing, or this category × brand). */
    items: number;
}

/**
 * W19's chips (§4.8): the child categories and brands with real evidence (D ≥ 2), by a(·) / b(·), at most
 * {@link SHORTCUTS_PER_KIND} each, each with at least {@link SHORTCUT_MIN_ITEMS} products behind it.
 */
export function rankShortcuts(
    children: ReadonlyArray<ShortcutCandidate>,
    categoryAffinity: ReadonlyMap<number, CategoryAffinity>,
    brands: ReadonlyArray<ShortcutCandidate>,
    brandAffinities: ReadonlyMap<number, BrandAffinity>,
): { categories: number[]; brands: number[] } {
    const pick = (
        candidates: ReadonlyArray<ShortcutCandidate>,
        read: (id: number) => { value: number; evidence: number } | null,
    ): number[] =>
        candidates
            .filter((candidate) => candidate.items >= SHORTCUT_MIN_ITEMS)
            .map((candidate) => ({ id: candidate.id, affinity: read(candidate.id) }))
            .filter(
                (entry): entry is { id: number; affinity: { value: number; evidence: number } } =>
                    entry.affinity !== null && entry.affinity.evidence >= MIN_CATEGORY_EVIDENCE,
            )
            .sort((a, b) => b.affinity.value - a.affinity.value || a.id - b.id)
            .slice(0, SHORTCUTS_PER_KIND)
            .map((entry) => entry.id);
    return {
        categories: pick(children, (id) => {
            const value = categoryAffinity.get(id);
            return value ? { value: value.a, evidence: value.evidence } : null;
        }),
        brands: pick(brands, (id) => {
            const value = brandAffinities.get(id);
            return value ? { value: value.b, evidence: value.evidence } : null;
        }),
    };
}

/** Popular products of a category, as W10 / W11 rank them: trend first where it exists, else popularity. */
export function popularOrder(candidates: ReadonlyArray<{ id: number; pop: number; trend: number }>, useTrend: boolean): number[] {
    const ranks = percentileRanks(candidates.map((candidate) => candidate.pop));
    return candidates
        .map((candidate, index) => ({ candidate, pop: ranks[index]! }))
        .sort(
            (a, b) => (useTrend ? b.candidate.trend - a.candidate.trend : 0) || b.pop - a.pop || a.candidate.id - b.candidate.id,
        )
        .map((entry) => entry.candidate.id);
}
