import { withAncestors } from "#services/recs/profile";
import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * The re-ranking layer every widget runs through (`docs/recommendations.md` §4.9). The scorer only
 * orders; this layer decides what may be shown:
 *
 * 1. **Hard filters**, outside any scorer: published, visible in the catalog, sellable
 *    (`products.stock_status` instock / onbackorder, the one availability definition), priced above 0;
 *    not merchant-excluded (a product, anything under an excluded category, or of an excluded brand), not "not interested",
 *    not in the cart, not the anchor, not bought in the last 60 days (W8 and substitute widgets), not
 *    already shown by another personal section of the page (page-level dedupe), and, where a widget
 *    sells on its discount, only honest discounts (PR-10).
 * 2. **Business rules**: merchant picks first, in their order, never diversified away.
 * 3. **Diversity** with Maximal Marginal Relevance (λ = 0.7) and the hard caps: when the candidates
 *    span at least 3 categories, at most half the list from one category (W8 adds its own 2-per-leaf
 *    cap); when they span at least 3 brands, at most 2 per brand per 8 slots.
 * 4. **Minimum count**: below the widget's minimum the list is reported short and the caller falls
 *    back (§4.10); a half-empty rail is never shown.
 *
 * Exploration (one randomized slot in 8) is Phase 2 and not built here.
 */

/** MMR's relevance weight λ (§4.9). */
export const MMR_LAMBDA = 0.7;
/** Products a widget may show: published, visible in the catalog, sellable, priced. */
export const SHOWABLE_VISIBILITY = ["visible", "catalog"] as const;
export const SELLABLE_STOCK = ["instock", "onbackorder"] as const;

/** What diversity needs to know about an item. Prices in minor units. */
export interface DiversityItem {
    /** The product's own (leaf) categories. */
    categories: number[];
    brandId: number | null;
    price: number;
}

/**
 * The diversity similarity (§4.9): 1 for a shared leaf category, 0.5 for a shared parent, 0.3 for the
 * same brand or a price within ±20%; the max applies.
 */
export function diversitySimilarity(a: DiversityItem, b: DiversityItem, parents: ReadonlyMap<number, number | null>): number {
    if (a.categories.some((category) => b.categories.includes(category))) return 1;
    const parentsOf = (item: DiversityItem) =>
        new Set(item.categories.map((category) => parents.get(category) ?? null).filter((p) => p !== null));
    const pa = parentsOf(a);
    let similarity = 0;
    for (const parent of parentsOf(b)) if (pa.has(parent)) similarity = 0.5;
    if (a.brandId !== null && a.brandId === b.brandId) similarity = Math.max(similarity, 0.3);
    const high = Math.max(a.price, b.price);
    if (high > 0 && Math.abs(a.price - b.price) <= 0.2 * high) similarity = Math.max(similarity, 0.3);
    return similarity;
}

export interface DiversityCaps {
    /** At most this many items per leaf category (when the candidates span ≥ 3 categories). */
    perLeaf?: number;
    /** At most this share of the list from one leaf category (when the candidates span ≥ 3 categories). */
    maxShare?: number;
}

/**
 * Maximal Marginal Relevance over scored candidates, with the hard caps (see {@link DiversityCaps})
 * and the brand cap (2 per 8 slots when the candidates span at least 3 brands). Capped-out and
 * unpicked candidates come back in `left`, in their input order, so a caller can still use them as
 * filler.
 */
export function diversify<T extends { item: DiversityItem; score: number }>(
    candidates: ReadonlyArray<T>,
    parents: ReadonlyMap<number, number | null>,
    count: number,
    caps: DiversityCaps = { maxShare: 0.5 },
): { picked: T[]; left: T[] } {
    const categories = new Set(candidates.flatMap((entry) => entry.item.categories));
    const brands = new Set(candidates.map((entry) => entry.item.brandId).filter((brand) => brand !== null));
    const categoryCaps = categories.size >= 3;
    const brandCap = brands.size >= 3 ? 2 * Math.max(1, Math.ceil(count / 8)) : Number.POSITIVE_INFINITY;
    const shareCap = caps.maxShare !== undefined ? Math.max(1, Math.floor(count * caps.maxShare)) : Number.POSITIVE_INFINITY;
    const leafCap = Math.min(caps.perLeaf ?? Number.POSITIVE_INFINITY, shareCap);
    const perLeaf = new Map<number, number>();
    const perBrand = new Map<number, number>();
    const picked: T[] = [];
    const pool = [...candidates];

    const blocked = (entry: T): boolean => {
        if (entry.item.brandId !== null && (perBrand.get(entry.item.brandId) ?? 0) >= brandCap) return true;
        if (!categoryCaps) return false;
        return entry.item.categories.some((category) => (perLeaf.get(category) ?? 0) >= leafCap);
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
    return { picked, left: pool };
}

/** One product's facts, loaded in one query for every candidate (§6.5: never cached). */
export interface CandidateFacts extends DiversityItem {
    id: number;
    /** Published, visible in the catalog, sellable and priced (§4.9's first filters). */
    showable: boolean;
    pop: number;
    /** Every brand of the product (`brandId` is the first, for diversity); absent means `[brandId]`. */
    brands?: number[];
}

/** The merchant's exclusions (`rec_settings`). */
export interface MerchantExclusions {
    /** Never shown by an automatic list. */
    productIds: ReadonlySet<number>;
    /** Nothing under these categories (or their descendants) is shown. */
    categoryIds: ReadonlySet<number>;
    /** No product of these brands is shown. */
    brandIds: ReadonlySet<number>;
    /** Products whose own lists show the merchant's picks only. */
    automaticOff: ReadonlySet<number>;
}

export const NO_EXCLUSIONS: MerchantExclusions = {
    productIds: new Set(),
    categoryIds: new Set(),
    brandIds: new Set(),
    automaticOff: new Set(),
};

export interface RerankCandidate {
    id: number;
    score: number;
    /** A merchant pick: kept first, in input order, never diversified away or merchant-excluded. */
    pinned?: boolean;
}

export interface RerankOptions {
    facts: ReadonlyMap<number, CandidateFacts>;
    parents: ReadonlyMap<number, number | null>;
    count: number;
    /** Below this, `enough` is false and the caller uses its fallback (§4.9 step 6). Default 1. */
    minCount?: number;
    /** The anchor product(s): never recommended to themselves. */
    anchors?: ReadonlySet<number>;
    cart?: ReadonlySet<number>;
    /** Bought by this shopper in the last 60 days (pass for W8 and substitute widgets only). */
    purchased?: ReadonlySet<number>;
    notInterested?: ReadonlySet<number>;
    /** Already shown by another personal section of the page (page-level dedupe). */
    shown?: ReadonlySet<number>;
    exclusions?: MerchantExclusions;
    /** Widgets that sell on the discount: only products in this set (honest discounts) survive. */
    honestOnly?: ReadonlySet<number>;
    /** Diversity on (default) or off (a merchant-ordered list). */
    diversity?: boolean;
    caps?: DiversityCaps;
}

export interface RerankResult {
    ids: number[];
    /** At least `minCount` items survived. */
    enough: boolean;
}

/** Whether a product sits under an excluded category (its own categories or any ancestor). */
export function inExcludedCategory(
    categories: ReadonlyArray<number>,
    excluded: ReadonlySet<number>,
    parents: ReadonlyMap<number, number | null>,
): boolean {
    if (excluded.size === 0) return false;
    return categories.some((category) => withAncestors(category, parents).some((id) => excluded.has(id)));
}

/** What the merchant-exclusion check needs to know about a product. */
export interface ExclusionSubject {
    id: number;
    categories: ReadonlyArray<number>;
    brandId?: number | null;
    brands?: ReadonlyArray<number>;
}

/**
 * Why the merchant's exclusions (§6.10) keep a product out of every automatic list: the product
 * itself, a category it sits under (descendants included), or one of its brands; `null` when none.
 */
export function merchantExclusionReason(
    subject: ExclusionSubject,
    exclusions: MerchantExclusions,
    parents: ReadonlyMap<number, number | null>,
): "product" | "category" | "brand" | null {
    if (exclusions.productIds.has(subject.id)) return "product";
    if (inExcludedCategory(subject.categories, exclusions.categoryIds, parents)) return "category";
    if (exclusions.brandIds.size > 0) {
        const brands = subject.brands ?? (subject.brandId === null || subject.brandId === undefined ? [] : [subject.brandId]);
        if (brands.some((brand) => exclusions.brandIds.has(brand))) return "brand";
    }
    return null;
}

/** The re-ranking layer (see the module comment). Pure. */
export function rerank(candidates: ReadonlyArray<RerankCandidate>, options: RerankOptions): RerankResult {
    const exclusions = options.exclusions ?? NO_EXCLUSIONS;
    const seen = new Set<number>();
    const pinned: number[] = [];
    const scored: Array<{ id: number; item: DiversityItem; score: number }> = [];

    for (const candidate of candidates) {
        if (seen.has(candidate.id)) continue;
        seen.add(candidate.id);
        const facts = options.facts.get(candidate.id);
        if (!facts || !facts.showable) continue;
        if (options.anchors?.has(candidate.id)) continue;
        if (options.cart?.has(candidate.id)) continue;
        if (options.purchased?.has(candidate.id)) continue;
        if (options.notInterested?.has(candidate.id)) continue;
        if (options.shown?.has(candidate.id)) continue;
        if (options.honestOnly && !options.honestOnly.has(candidate.id)) continue;
        if (candidate.pinned) {
            pinned.push(candidate.id);
            continue;
        }
        if (merchantExclusionReason(facts, exclusions, options.parents) !== null) continue;
        scored.push({ id: candidate.id, item: facts, score: candidate.score });
    }

    const count = Math.max(0, options.count);
    const ids = pinned.slice(0, count);
    const room = count - ids.length;
    if (room > 0) {
        if (options.diversity === false) {
            ids.push(...scored.slice(0, room).map((entry) => entry.id));
        } else {
            const top = Math.max(...scored.map((entry) => entry.score), 0);
            const normalized = scored.map((entry) => ({ ...entry, score: top > 0 ? entry.score / top : 0 }));
            const { picked } = diversify(normalized, options.parents, room, options.caps ?? { maxShare: 0.5 });
            ids.push(...picked.map((entry) => entry.id));
        }
    }
    return { ids, enough: ids.length >= Math.max(1, options.minCount ?? 1) };
}

interface FactsRow {
    id: string | number;
    categories: Array<string | number> | null;
    brand_id: string | number | null;
    brands: Array<string | number> | null;
    price: string | number | null;
    showable: boolean;
    pop: number | null;
}

/**
 * The candidates' facts in one statement (`WHERE id = ANY($1)`, §6.5), under the shop's RLS context
 * and with the explicit tenant predicate (§6.11). Deleted and unknown ids are simply missing.
 */
export async function loadCandidateFacts(ids: ReadonlyArray<number>): Promise<Map<number, CandidateFacts>> {
    const facts = new Map<number, CandidateFacts>();
    const unique = [...new Set(ids)];
    if (unique.length === 0) return facts;
    const tenant = String(currentTenantId());
    const result = await currentTrx().rawQuery<{ rows: FactsRow[] }>(
        `SELECT p.id,
                (SELECT array_agg(l.category_id ORDER BY l.category_id) FROM product_category_links l
                  WHERE l.product_id = p.id AND l.tenant_id = p.tenant_id) AS categories,
                (SELECT min(b.brand_id) FROM product_brand_links b
                  WHERE b.product_id = p.id AND b.tenant_id = p.tenant_id) AS brand_id,
                (SELECT array_agg(b.brand_id ORDER BY b.brand_id) FROM product_brand_links b
                  WHERE b.product_id = p.id AND b.tenant_id = p.tenant_id) AS brands,
                COALESCE(p.current_price, p.regular_price) AS price,
                (p.status = 'publish'
                   AND p.catalog_visibility IN (${SHOWABLE_VISIBILITY.map((v) => `'${v}'`).join(", ")})
                   AND p.stock_status IN (${SELLABLE_STOCK.map((v) => `'${v}'`).join(", ")})
                   AND COALESCE(p.current_price, p.regular_price, 0) > 0) AS showable,
                s.pop
           FROM products p
           LEFT JOIN product_stats s ON s.product_id = p.id AND s.tenant_id = p.tenant_id
          WHERE p.tenant_id = ? AND p.id = ANY(?::bigint[]) AND p.deleted_at IS NULL`,
        [tenant, unique],
    );
    for (const row of result.rows) {
        const id = Number(row.id);
        facts.set(id, {
            id,
            categories: (row.categories ?? []).map(Number),
            brandId: row.brand_id === null ? null : Number(row.brand_id),
            brands: (row.brands ?? []).map(Number),
            price: row.price === null ? 0 : Number(row.price),
            showable: row.showable === true,
            pop: Number(row.pop ?? 0),
        });
    }
    return facts;
}

/** Every category's parent in the current shop (one statement). */
export async function loadCategoryParents(): Promise<Map<number, number | null>> {
    const result = await currentTrx().rawQuery<{ rows: Array<{ id: string | number; parent_id: string | number | null }> }>(
        "SELECT id, parent_id FROM product_categories WHERE tenant_id = ?",
        [String(currentTenantId())],
    );
    return new Map(result.rows.map((row) => [Number(row.id), row.parent_id === null ? null : Number(row.parent_id)]));
}

/** The merchant-exclusions hook: the shop's `rec_settings` row, or none. */
export async function loadMerchantExclusions(): Promise<MerchantExclusions> {
    const result = await currentTrx().rawQuery<{
        rows: Array<{
            excluded_product_ids: Array<string | number> | null;
            excluded_category_ids: Array<string | number> | null;
            excluded_brand_ids: Array<string | number> | null;
            automatic_off_product_ids: Array<string | number> | null;
        }>;
    }>(
        "SELECT excluded_product_ids, excluded_category_ids, excluded_brand_ids, automatic_off_product_ids FROM rec_settings WHERE tenant_id = ?",
        [String(currentTenantId())],
    );
    const row = result.rows[0];
    if (!row) return NO_EXCLUSIONS;
    const set = (values: Array<string | number> | null) => new Set((values ?? []).map(Number));
    return {
        productIds: set(row.excluded_product_ids),
        categoryIds: set(row.excluded_category_ids),
        brandIds: set(row.excluded_brand_ids),
        automaticOff: set(row.automatic_off_product_ids),
    };
}
