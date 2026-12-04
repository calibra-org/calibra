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

/** The source of each shown id, from the candidates it came from (unknown ids read as content). */
function sourcesOf(ids: number[], origin: ReadonlyMap<number, NeighborSource>): Array<NeighborSource | "fallback"> {
    return ids.map((id) => origin.get(id) ?? "content");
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

/** A product's current merchant picks: upsells ("similar picks") and cross-sells ("goes with"), in their order. */
export async function loadProductPicks(productId: number): Promise<{ similar: number[]; goesWith: number[] }> {
    const tenant = String(currentTenantId());
    const read = async (table: "product_upsells" | "product_cross_sells") => {
        const result = await currentTrx().rawQuery<{ rows: Array<{ related_product_id: string | number }> }>(
            `SELECT related_product_id FROM ${table} WHERE tenant_id = ? AND product_id = ? ORDER BY position, related_product_id`,
            [tenant, productId],
        );
        return result.rows.map((row) => Number(row.related_product_id));
    };
    return { similar: await read("product_upsells"), goesWith: await read("product_cross_sells") };
}

interface Candidates {
    candidates: RerankCandidate[];
    origin: Map<number, NeighborSource>;
}

/**
 * The read-time candidates (§6.10): the merchant's CURRENT picks first and pinned (so an edit in the
 * product editor shows at once, not after the night), then the stored list's computed entries, unless
 * the merchant switched automatic suggestions off for this product (picks only).
 */
export function candidatesOf(list: StoredList | null, picks: ReadonlyArray<number>, automatic: boolean): Candidates {
    const origin = new Map<number, NeighborSource>();
    const candidates: RerankCandidate[] = [];
    for (const id of picks) {
        if (origin.has(id)) continue;
        origin.set(id, "picked");
        candidates.push({ id, score: 1, pinned: true });
    }
    if (automatic && list) {
        list.ids.forEach((id, index) => {
            const code = list.sources[index] ?? 0;
            if (code === NEIGHBOR_SOURCE.picked || origin.has(id)) return;
            origin.set(id, SOURCE_NAME.get(code) ?? "content");
            candidates.push({ id, score: list.scores[index] ?? 0 });
        });
    }
    return { candidates, origin };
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

    const automatic = !exclusions.automaticOff.has(request.productId);

    if (request.kind === "also_viewed") {
        const list = automatic ? await readNeighborList(request.productId, "also_viewed") : null;
        const { candidates, origin } = candidatesOf(list, [], automatic);
        const own = await run(candidates, true, Math.max(minCount, MIN_ALSO_VIEWED));
        if (own.enough) return { ids: own.ids, kind: "also_viewed", source: "list", sources: sourcesOf(own.ids, origin) };
        return relatedProducts({ ...request, kind: "similar" });
    }

    const picks = await loadProductPicks(request.productId);
    const list = await readNeighborList(request.productId, request.kind);
    const { candidates, origin } = candidatesOf(list, request.kind === "similar" ? picks.similar : picks.goesWith, automatic);
    const stored = await run(candidates, request.kind === "similar", minCount);
    if (stored.enough) return { ids: stored.ids, kind: request.kind, source: "list", sources: sourcesOf(stored.ids, origin) };
    /** `goes_with` never pads; with automatic suggestions off, the merchant's picks are the whole list. */
    if (request.kind === "goes_with" || !automatic) return { ids: [], kind: request.kind, source: "none", sources: [] };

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
