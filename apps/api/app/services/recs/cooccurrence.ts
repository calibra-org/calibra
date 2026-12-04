/**
 * Item-to-item co-occurrence (`docs/recommendations.md` §4.4, decision D6). Pure: the caller builds
 * the baskets (one visit, one cart, one buyer's merged orders); this module counts, gates and ranks.
 *
 * ```
 * ω_b   = 2^(−age_b / H)                            the basket's decay weight
 * n_i   = Σ ω_b · u_bi                              u_bi = 0.25 for a view reached through a rec click, else 1
 * n_ij  = Σ ω_b · min(u_bi, u_bj)                   over baskets holding both
 * n     = Σ ω_b                                     over all baskets
 * v_ij  = distinct owners (visitors, cart owners, buyers) behind the baskets holding both
 *
 * keep (i, j) when v_ij ≥ v_min  and  n_ij > n_i · n_j / n  and  G² ≥ τ
 * cf(i, j) = n_ij / sqrt(n_i · n_j) · n_ij / (n_ij + h)            ranks the survivors, top K per item
 * ```
 *
 * Support is counted in people, never in baskets: one person (the owner testing the shop) can never
 * create a pair, however often they repeat it. Every threshold counts raw distinct things; the decayed
 * weights only rank.
 */

/** One basket's item. */
export interface BasketItem {
    productId: number;
    /** u_bi: 1, or {@link REC_CLICK_VIEW_WEIGHT} for a view reached through a recommendation click. */
    weight: number;
}

export interface Basket {
    /** Who stands behind the basket (visitor hash, cart owner, buyer key): support counts these. */
    owner: string;
    /** ω_b, the basket's decay weight. */
    weight: number;
    /** Distinct products, at most {@link MAX_BASKET_ITEMS}. */
    items: BasketItem[];
}

/** A product view reached through a recommendation click weighs this much in co-view baskets (D6). */
export const REC_CLICK_VIEW_WEIGHT = 0.25;
/** Baskets keep their first 20 distinct products (§4.4, §5.4). */
export const MAX_BASKET_ITEMS = 20;
/** τ: G² for p ≈ 0.001 at one degree of freedom (§4.4). */
export const LLR_THRESHOLD = 10.83;
/** The shrinkage constant h of the shrunk cosine. */
export const COSINE_SHRINK = 5;
/** Stored neighbours per product and relation. */
export const NEIGHBORS_PER_ITEM = 30;

export type Relation = "co_view" | "co_cart" | "co_buy";

/** The relations, with their windows, basket half-lives and distinct-support minimums (§4.4). */
export const RELATIONS: Record<Relation, { windowDays: number; halfLifeDays: number; minSupport: number }> = {
    co_view: { windowDays: 90, halfLifeDays: 30, minSupport: 3 },
    co_cart: { windowDays: 180, halfLifeDays: 60, minSupport: 3 },
    co_buy: { windowDays: 365, halfLifeDays: 180, minSupport: 2 },
};

/** ω = 2^(−age / H). A basket from the future counts as fresh. */
export function decayWeight(ageMs: number, halfLifeDays: number): number {
    return 2 ** (-Math.max(0, ageMs) / (halfLifeDays * 86_400_000));
}

/**
 * Dunning's log-likelihood ratio G² for a 2×2 table (`0 · ln 0 = 0`). With decayed counts it is a
 * well-behaved filter rather than a formal test; the distinct-support rule keeps the small end honest.
 */
export function logLikelihoodRatio(k11: number, k12: number, k21: number, k22: number): number {
    const cells = [k11, k12, k21, k22].map((k) => Math.max(0, k));
    const [a, b, c, d] = cells as [number, number, number, number];
    const n = a + b + c + d;
    if (n <= 0) return 0;
    const row1 = a + b;
    const row2 = c + d;
    const col1 = a + c;
    const col2 = b + d;
    const term = (k: number, row: number, col: number): number =>
        k > 0 && row > 0 && col > 0 ? k * Math.log((k * n) / (row * col)) : 0;
    const g2 = 2 * (term(a, row1, col1) + term(b, row1, col2) + term(c, row2, col1) + term(d, row2, col2));
    return Math.max(0, g2);
}

/** G² of a pair from its counts (§4.4's table). */
export function pairLlr(nij: number, ni: number, nj: number, n: number): number {
    return logLikelihoodRatio(nij, ni - nij, nj - nij, n - ni - nj + nij);
}

/** cf(i, j) = n_ij / sqrt(n_i · n_j) · n_ij / (n_ij + h). */
export function shrunkCosine(nij: number, ni: number, nj: number, shrink: number = COSINE_SHRINK): number {
    if (nij <= 0 || ni <= 0 || nj <= 0) return 0;
    return (nij / Math.sqrt(ni * nj)) * (nij / (nij + shrink));
}

/**
 * Amazon's z-score `(N − E) / √E` (Smith & Linden 2017), an alternative scorer the harness compares
 * against the shrunk cosine (§4.4). Adopted only if it wins offline.
 */
export function zScore(nij: number, ni: number, nj: number, n: number): number {
    if (n <= 0) return 0;
    const expected = (ni * nj) / n;
    return expected > 0 ? (nij - expected) / Math.sqrt(expected) : 0;
}

export interface Neighbor {
    id: number;
    /** The ranking score (shrunk cosine, or the alternative scorer). */
    score: number;
    nij: number;
    /** v_ij: distinct owners behind the pair. */
    support: number;
    llr: number;
}

export interface CooccurrenceOptions {
    minSupport: number;
    tau?: number;
    perItem?: number;
    shrink?: number;
    /** The ranking score of a surviving pair (default: shrunk cosine). */
    scorer?: "cosine" | "zscore";
}

export interface CooccurrenceResult {
    /** Gated, ranked neighbours per product (only products with at least one). */
    neighbors: Map<number, Neighbor[]>;
    /** s_i: distinct owners whose baskets hold the product together with another one. */
    support: Map<number, number>;
    /** n: Σ ω_b over every basket. */
    total: number;
    baskets: number;
    /** Candidate pairs that reached the significance test (support passed). */
    pairsTested: number;
    pairsKept: number;
}

interface PairAgg {
    nij: number;
    /** Distinct owners, collected only up to the minimum (support never needs more). */
    owners: string[];
    ownerCount: number;
}

/** Normalize a basket: distinct products (the heaviest weight wins), capped at {@link MAX_BASKET_ITEMS}. */
export function normalizeBasket(items: ReadonlyArray<BasketItem>): BasketItem[] {
    const seen = new Map<number, BasketItem>();
    for (const item of items) {
        const existing = seen.get(item.productId);
        if (existing) {
            if (item.weight > existing.weight) existing.weight = item.weight;
            continue;
        }
        if (seen.size >= MAX_BASKET_ITEMS) continue;
        seen.set(item.productId, { productId: item.productId, weight: item.weight });
    }
    return [...seen.values()];
}

/**
 * Count, gate and rank every pair of one relation's baskets. Baskets with fewer than two distinct
 * products count toward nothing (they hold no pair and are not baskets by §4.4's definition). Items
 * with fewer than `minSupport` distinct owners are skipped before pairing: they can never pass the
 * support gate, so they cost no pair memory.
 */
export function buildCooccurrence(baskets: ReadonlyArray<Basket>, options: CooccurrenceOptions): CooccurrenceResult {
    const tau = options.tau ?? LLR_THRESHOLD;
    const perItem = options.perItem ?? NEIGHBORS_PER_ITEM;
    const shrink = options.shrink ?? COSINE_SHRINK;
    const minSupport = Math.max(1, options.minSupport);

    const normalized = baskets
        .map((basket) => ({ owner: basket.owner, weight: basket.weight, items: normalizeBasket(basket.items) }))
        .filter((basket) => basket.items.length >= 2 && basket.weight > 0);

    let total = 0;
    const itemWeight = new Map<number, number>();
    const itemOwners = new Map<number, Set<string>>();
    for (const basket of normalized) {
        total += basket.weight;
        for (const item of basket.items) {
            itemWeight.set(item.productId, (itemWeight.get(item.productId) ?? 0) + basket.weight * item.weight);
            let owners = itemOwners.get(item.productId);
            if (!owners) {
                owners = new Set<string>();
                itemOwners.set(item.productId, owners);
            }
            owners.add(basket.owner);
        }
    }

    const support = new Map<number, number>();
    for (const [id, owners] of itemOwners) support.set(id, owners.size);

    /** Pair counts keyed low id → high id → aggregate. */
    const pairs = new Map<number, Map<number, PairAgg>>();
    for (const basket of normalized) {
        const eligible = basket.items.filter((item) => (support.get(item.productId) ?? 0) >= minSupport);
        if (eligible.length < 2) continue;
        eligible.sort((a, b) => a.productId - b.productId);
        for (let x = 0; x < eligible.length; x += 1) {
            const a = eligible[x]!;
            let row = pairs.get(a.productId);
            if (!row) {
                row = new Map<number, PairAgg>();
                pairs.set(a.productId, row);
            }
            for (let y = x + 1; y < eligible.length; y += 1) {
                const b = eligible[y]!;
                let agg = row.get(b.productId);
                if (!agg) {
                    agg = { nij: 0, owners: [], ownerCount: 0 };
                    row.set(b.productId, agg);
                }
                agg.nij += basket.weight * Math.min(a.weight, b.weight);
                if (agg.ownerCount < minSupport && !agg.owners.includes(basket.owner)) {
                    agg.owners.push(basket.owner);
                    agg.ownerCount += 1;
                }
            }
        }
    }

    const lists = new Map<number, Neighbor[]>();
    const push = (from: number, neighbor: Neighbor) => {
        let list = lists.get(from);
        if (!list) {
            list = [];
            lists.set(from, list);
        }
        list.push(neighbor);
    };

    let pairsTested = 0;
    let pairsKept = 0;
    for (const [i, row] of pairs) {
        const ni = itemWeight.get(i) ?? 0;
        for (const [j, agg] of row) {
            if (agg.ownerCount < minSupport) continue;
            pairsTested += 1;
            const nj = itemWeight.get(j) ?? 0;
            const nij = agg.nij;
            if (!(nij > (ni * nj) / total)) continue;
            const llr = pairLlr(nij, ni, nj, total);
            if (llr < tau) continue;
            pairsKept += 1;
            const score = options.scorer === "zscore" ? zScore(nij, ni, nj, total) : shrunkCosine(nij, ni, nj, shrink);
            const pairSupport = Math.min(agg.ownerCount, support.get(i) ?? 0, support.get(j) ?? 0);
            push(i, { id: j, score, nij, support: pairSupport, llr });
            push(j, { id: i, score, nij, support: pairSupport, llr });
        }
    }

    for (const [id, list] of lists) {
        list.sort((a, b) => b.score - a.score || b.nij - a.nij || a.id - b.id);
        lists.set(id, list.slice(0, perItem));
    }

    return { neighbors: lists, support, total, baskets: normalized.length, pairsTested, pairsKept };
}
