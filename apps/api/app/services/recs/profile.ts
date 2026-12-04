/**
 * The visitor profile behind every personal widget (`docs/recommendations.md` §4.2, §4.7). Pure:
 * the caller loads the seeds and the shop's category facts; nothing here touches the database.
 *
 * There is no server-side profile of a guest (D8, PR-3): the seeds come from the browser's own list
 * in the request body, or from a member's account tables, and the profile lives for one request.
 */

export type SeedKind = "view" | "cart" | "wishlist" | "alert" | "purchase";

/** Weight w and half-life H per signal (§4.2). A cart line has no timestamp: it weighs as if fresh. */
export const SIGNALS: Record<SeedKind, { weight: number; halfLifeDays: number }> = {
    view: { weight: 1, halfLifeDays: 7 },
    cart: { weight: 3, halfLifeDays: 14 },
    wishlist: { weight: 3, halfLifeDays: 30 },
    alert: { weight: 3, halfLifeDays: 30 },
    purchase: { weight: 5, halfLifeDays: 60 },
};

/** The Dirichlet prior's strength α (§4.7). */
export const AFFINITY_ALPHA = 4;
/** A category needs this much raw evidence D(c) to count (§4.7). */
export const MIN_CATEGORY_EVIDENCE = 2;
/** ... and at least this many sellable products in its own listing (the "see all" never lands near-empty). */
export const MIN_CATEGORY_LISTING = 8;
/** At most this many seeds enter a profile (§4.7). */
export const MAX_SEEDS = 50;

/** Evidence (the visitor gate and a category's D(c)) only counts events this recent (§4.1). */
export const EVIDENCE_WINDOW_DAYS = 30;
/** The visitor gate: this many distinct products viewed in the window, or one cart / wishlist / alert (§4.1). */
export const MIN_VISITOR_VIEWS = 2;

const DAY_MS = 86_400_000;

export interface Seed {
    productId: number;
    kind: SeedKind;
    /** When it happened; `null` (a cart line) counts as now. */
    at: Date | null;
}

/** Whether a seed falls inside the evidence window (a cart line, with no timestamp, always does). */
export function withinEvidenceWindow(seed: Seed, now: Date): boolean {
    return seed.at === null || now.getTime() - seed.at.getTime() <= EVIDENCE_WINDOW_DAYS * DAY_MS;
}

/**
 * The visitor-level gate of W6 / W8 (§4.1): at least {@link MIN_VISITOR_VIEWS} distinct products
 * viewed, or one cart line, wishlist entry or alert, within {@link EVIDENCE_WINDOW_DAYS} days. One
 * curiosity click never unlocks a personal title; purchases are not intent evidence here.
 */
export function visitorHasEvidence(seeds: ReadonlyArray<Seed>, now: Date): boolean {
    const viewed = new Set<number>();
    for (const seed of seeds) {
        if (!withinEvidenceWindow(seed, now)) continue;
        if (seed.kind === "cart" || seed.kind === "wishlist" || seed.kind === "alert") return true;
        if (seed.kind === "view") {
            viewed.add(seed.productId);
            if (viewed.size >= MIN_VISITOR_VIEWS) return true;
        }
    }
    return false;
}

/** w_e = w(type) · 2^(−age / H(type)); a future timestamp counts as now. */
export function seedWeight(seed: Seed, now: Date): number {
    const signal = SIGNALS[seed.kind];
    const ageDays = seed.at ? Math.max(0, now.getTime() - seed.at.getTime()) / DAY_MS : 0;
    return signal.weight * 2 ** (-ageDays / signal.halfLifeDays);
}

/** The shop's category facts the profile needs (loaded once per shop and cached). */
export interface CategoryFacts {
    /** Every category's parent (`null` for a root). */
    parents: ReadonlyMap<number, number | null>;
    /** Sellable products linked to the category itself (its own listing). */
    ownSellable: ReadonlyMap<number, number>;
    /** Sellable products in the category or its descendants, as a share of the shop's sellable products. */
    productShare: ReadonlyMap<number, number>;
    /** Product views in the category or its descendants, as a share of the shop's views; `null` in a T0 shop. */
    viewShare: ReadonlyMap<number, number> | null;
}

/** The category and all its ancestors (cycle-safe). */
export function withAncestors(categoryId: number, parents: ReadonlyMap<number, number | null>): number[] {
    const chain: number[] = [];
    const seen = new Set<number>();
    let current: number | null | undefined = categoryId;
    while (current !== null && current !== undefined && !seen.has(current)) {
        chain.push(current);
        seen.add(current);
        current = parents.get(current) ?? null;
    }
    return chain;
}

/** A category's depth (0 for a root). */
function depth(categoryId: number, parents: ReadonlyMap<number, number | null>): number {
    return withAncestors(categoryId, parents).length - 1;
}

/** Card-level categories (the first two levels) with a listing big enough: K in the prior's floor. */
export function cardLevelCount(facts: CategoryFacts): number {
    let count = 0;
    for (const id of facts.parents.keys()) {
        if (depth(id, facts.parents) <= 1 && (facts.ownSellable.get(id) ?? 0) >= MIN_CATEGORY_LISTING) count += 1;
    }
    return Math.max(1, count);
}

export interface CategoryAffinity {
    /** Smoothed affinity a(c), used for ranking. */
    a: number;
    /** Raw evidence D(c), used for gates. */
    evidence: number;
    /** Whether the category passes the gates (D ≥ 2 and a listing of ≥ 8 sellable products). */
    eligible: boolean;
}

/**
 * Category affinity smoothed toward the shop's own mix (§4.7):
 *
 * ```
 * W(c) = Σ_e w_e · [product_e ∈ c or a descendant]      split evenly across a product's leaf categories
 * D(c) = distinct products viewed in c + 2 · [any cart, wishlist or alert in c]
 * p(c) = max(0.5 · view_share + 0.5 · product_share, 0.2 / K)     T0: max(product_share, 0.2 / K)
 * a(c) = (W(c) + α · p(c)) / (W + α)
 * ```
 *
 * Only categories that some seed touches are returned (every other category has no evidence and can
 * never be eligible). Seeds whose product has no category still add to W.
 */
export function categoryAffinity(
    seeds: ReadonlyArray<Seed>,
    productCategories: ReadonlyMap<number, ReadonlyArray<number>>,
    facts: CategoryFacts,
    now: Date,
): Map<number, CategoryAffinity> {
    const weightBy = new Map<number, number>();
    const viewedIn = new Map<number, Set<number>>();
    const intentIn = new Set<number>();
    let total = 0;

    for (const seed of seeds.slice(0, MAX_SEEDS)) {
        const weight = seedWeight(seed, now);
        total += weight;
        const leaves = productCategories.get(seed.productId) ?? [];
        if (leaves.length === 0) continue;
        const share = weight / leaves.length;
        const touched = new Set<number>();
        for (const leaf of leaves) {
            for (const category of withAncestors(leaf, facts.parents)) {
                weightBy.set(category, (weightBy.get(category) ?? 0) + share);
                touched.add(category);
            }
        }
        /** Only recent events are evidence (§4.1); older ones keep their decayed weight for ranking. */
        if (!withinEvidenceWindow(seed, now)) continue;
        for (const category of touched) {
            if (seed.kind === "view") {
                const products = viewedIn.get(category) ?? new Set<number>();
                products.add(seed.productId);
                viewedIn.set(category, products);
            } else if (seed.kind === "cart" || seed.kind === "wishlist" || seed.kind === "alert") {
                intentIn.add(category);
            }
        }
    }

    const floor = 0.2 / cardLevelCount(facts);
    const result = new Map<number, CategoryAffinity>();
    for (const [category, weight] of weightBy) {
        const productShare = facts.productShare.get(category) ?? 0;
        const mixed = facts.viewShare ? 0.5 * (facts.viewShare.get(category) ?? 0) + 0.5 * productShare : productShare;
        const prior = Math.max(mixed, floor);
        const a = (weight + AFFINITY_ALPHA * prior) / (total + AFFINITY_ALPHA);
        const evidence = (viewedIn.get(category)?.size ?? 0) + (intentIn.has(category) ? 2 : 0);
        const eligible = evidence >= MIN_CATEGORY_EVIDENCE && (facts.ownSellable.get(category) ?? 0) >= MIN_CATEGORY_LISTING;
        result.set(category, { a, evidence, eligible });
    }
    return result;
}

/**
 * aff(d) = a(c*) / max_c a(c), where c* is the product's best eligible category (its own categories and
 * their ancestors) and the max runs over every eligible category; 0 when none of its categories is
 * eligible (§4.8: no category evidence, no relevance).
 */
export function productAffinity(
    leaves: ReadonlyArray<number>,
    affinity: ReadonlyMap<number, CategoryAffinity>,
    parents: ReadonlyMap<number, number | null>,
): { score: number; categoryId: number | null } {
    let top = 0;
    for (const value of affinity.values()) if (value.eligible && value.a > top) top = value.a;
    if (top <= 0) return { score: 0, categoryId: null };
    let best: { a: number; id: number } | null = null;
    for (const leaf of leaves) {
        for (const category of withAncestors(leaf, parents)) {
            const value = affinity.get(category);
            if (!value?.eligible) continue;
            if (!best || value.a > best.a || (value.a === best.a && category < best.id)) best = { a: value.a, id: category };
        }
    }
    return best ? { score: best.a / top, categoryId: best.id } : { score: 0, categoryId: null };
}
