import { MIN_ALSO_VIEWED, NEIGHBOR_KIND, NEIGHBOR_SOURCE, type NeighborKind, type NeighborSource } from "#services/recs/blend";
import {
    type CandidateFacts,
    loadCandidateFacts,
    loadCategoryParents,
    loadMerchantExclusions,
    type RerankCandidate,
    rerank,
} from "#services/recs/rerank";
import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * Serving a product's related items (`docs/recommendations.md` §3.4 W1–W3, §4.9, §4.10). Reads the
 * precomputed list, runs it through the re-ranking layer and applies the widget's fallback chain:
 *
 * - `similar` (W1): its list; below the minimum, the cold-start fallback "same category by
 *   popularity" (`source: fallback`, which the widget titles honestly); below that, hidden.
 * - `also_viewed` (W2): its list when at least 4 gated neighbours survive; else W1's list under W1's
 *   title (`kind: similar`), else hidden.
 * - `goes_with` (W3): its list; never padded (weak complements backfire), so below the minimum it hides.
 *
 * The product-page integration (P1.3) caches this under `recs:product:{id}`; nothing here is cached.
 */

export interface RelatedRequest {
    productId: number;
    kind: NeighborKind;
    count: number;
    /** Below this the widget falls back (default: 4, the rail minimum). */
    minCount?: number;
    cart?: ReadonlySet<number>;
    purchased?: ReadonlySet<number>;
    notInterested?: ReadonlySet<number>;
    shown?: ReadonlySet<number>;
}

export interface RelatedResult {
    ids: number[];
    /** The list actually shown (W2 may hand over to W1). */
    kind: NeighborKind;
    /** `list`: the precomputed list; `fallback`: same category by popularity; `none`: hide the widget. */
    source: "list" | "fallback" | "none";
    /** Where each shown item came from (`fallback` for the same-category fallback), parallel to `ids`. */
    sources: Array<NeighborSource | "fallback">;
}

const SOURCE_NAME = new Map<number, NeighborSource>(
    Object.entries(NEIGHBOR_SOURCE).map(([name, code]) => [code, name as NeighborSource]),
);

/** The stored source of each shown id. */
function sourcesOf(ids: number[], list: StoredList | null): Array<NeighborSource | "fallback"> {
    const byId = new Map<number, NeighborSource>();
    list?.ids.forEach((id, index) => {
        const name = SOURCE_NAME.get(list.sources[index] ?? 0);
        if (name && !byId.has(id)) byId.set(id, name);
    });
    return ids.map((id) => byId.get(id) ?? "content");
}

export const DEFAULT_MIN_COUNT = 4;

interface StoredList {
    ids: number[];
    sources: number[];
    scores: number[];
}

/** One product's stored list of one kind, or `null`. */
export async function readNeighborList(productId: number, kind: NeighborKind): Promise<StoredList | null> {
    const result = await currentTrx().rawQuery<{
        rows: Array<{ neighbor_ids: Array<string | number>; sources: number[]; scores: number[] }>;
    }>("SELECT neighbor_ids, sources, scores FROM product_neighbors WHERE tenant_id = ? AND product_id = ? AND kind = ?", [
        String(currentTenantId()),
        productId,
        NEIGHBOR_KIND[kind],
    ]);
    const row = result.rows[0];
    if (!row) return null;
    return { ids: row.neighbor_ids.map(Number), sources: row.sources.map(Number), scores: row.scores.map(Number) };
}

/**
 * The cold-start fallback (§4.10): products sharing the anchor's own categories, then its parent
 * categories' other children, by the frozen popularity rank (unranked last, by review count, then id).
 */
export async function sameCategoryByPopularity(productId: number, limit: number): Promise<number[]> {
    const tenant = String(currentTenantId());
    const result = await currentTrx().rawQuery<{ rows: Array<{ id: string | number }> }>(
        `WITH own AS (
            SELECT l.category_id FROM product_category_links l WHERE l.tenant_id = ? AND l.product_id = ?
         ),
         near AS (
            SELECT category_id, 0 AS tier FROM own
            UNION
            SELECT c.id, 1 FROM product_categories c
              JOIN product_categories mine ON mine.id IN (SELECT category_id FROM own) AND mine.tenant_id = c.tenant_id
             WHERE c.tenant_id = ? AND mine.parent_id IS NOT NULL AND c.parent_id = mine.parent_id
         ),
         ranked AS (
            SELECT l.product_id, min(n.tier) AS tier
              FROM product_category_links l JOIN near n ON n.category_id = l.category_id
             WHERE l.tenant_id = ? AND l.product_id <> ?
             GROUP BY l.product_id
         )
         SELECT p.id
           FROM ranked r
           JOIN products p ON p.id = r.product_id AND p.tenant_id = ? AND p.deleted_at IS NULL
           LEFT JOIN product_stats s ON s.product_id = p.id AND s.tenant_id = p.tenant_id
          ORDER BY r.tier, s.popularity_rank ASC NULLS LAST, p.review_count DESC, p.id
          LIMIT ?`,
        [tenant, productId, tenant, tenant, productId, tenant, limit],
    );
    return result.rows.map((row) => Number(row.id));
}

function candidatesOf(list: StoredList | null): RerankCandidate[] {
    if (!list) return [];
    return list.ids.map((id, index) => ({
        id,
        score: list.scores[index] ?? 0,
        pinned: list.sources[index] === NEIGHBOR_SOURCE.picked,
    }));
}

/** A product's related items for one widget, with the fallback chain (see the module comment). */
export async function relatedProducts(request: RelatedRequest): Promise<RelatedResult> {
    const minCount = request.minCount ?? DEFAULT_MIN_COUNT;
    const parents = await loadCategoryParents();
    const exclusions = await loadMerchantExclusions();
    const anchors = new Set([request.productId]);

    const run = async (candidates: RerankCandidate[], diversity: boolean, min: number) => {
        const facts: Map<number, CandidateFacts> = await loadCandidateFacts(candidates.map((candidate) => candidate.id));
        return rerank(candidates, {
            facts,
            parents,
            count: request.count,
            minCount: min,
            anchors,
            cart: request.cart,
            purchased: request.purchased,
            notInterested: request.notInterested,
            shown: request.shown,
            exclusions,
            diversity,
        });
    };

    if (request.kind === "also_viewed") {
        const list = await readNeighborList(request.productId, "also_viewed");
        const own = await run(candidatesOf(list), true, Math.max(minCount, MIN_ALSO_VIEWED));
        if (own.enough) return { ids: own.ids, kind: "also_viewed", source: "list", sources: sourcesOf(own.ids, list) };
        return relatedProducts({ ...request, kind: "similar" });
    }

    const list = await readNeighborList(request.productId, request.kind);
    const stored = await run(candidatesOf(list), request.kind === "similar", minCount);
    if (stored.enough) return { ids: stored.ids, kind: request.kind, source: "list", sources: sourcesOf(stored.ids, list) };
    if (request.kind === "goes_with") return { ids: [], kind: "goes_with", source: "none", sources: [] };

    const fallbackIds = await sameCategoryByPopularity(request.productId, request.count * 3);
    const fallback = await run(
        fallbackIds.map((id, index) => ({ id, score: 1 - index / Math.max(1, fallbackIds.length) })),
        true,
        minCount,
    );
    if (fallback.enough) {
        return { ids: fallback.ids, kind: "similar", source: "fallback", sources: fallback.ids.map(() => "fallback" as const) };
    }
    return { ids: [], kind: "similar", source: "none", sources: [] };
}
