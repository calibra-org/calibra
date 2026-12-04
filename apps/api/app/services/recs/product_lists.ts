import type { NeighborKind, NeighborSource } from "#services/recs/blend";
import { relatedProducts } from "#services/recs/related";

/**
 * The product page's public recommendation lists (`docs/recommendations.md` §3.4 W1–W3, §6.7): the
 * three stored neighbour lists of one product, re-ranked and run through their fallback chains, as
 * the product detail payload carries them (`recs`). Public: the same for every shopper, cached with
 * the detail under `recs:product:{id}` (the nightly run busts it when a list changes on screen).
 *
 * - `similar` (W1): the list, else same category by popularity (`source: fallback`, titled
 *   honestly by the storefront), else `null` (hidden).
 * - `also_viewed` (W2): the gated co-view list (≥ 4); below that it hands over to W1's list
 *   (`kind: similar`), which the storefront hides when W1 is on the same page.
 * - `goes_with` (W3): cross-sells, co-buy, co-cart; never padded, `null` below 2. The storefront
 *   titles it "Frequently bought together" only when at least 2 of the items it shows came from
 *   co-purchases (`sources`; a co-buy pair already needs 2 distinct buyers).
 */

/** The longest product-page rail (the `pdp_related` section's `count` cap). */
export const PRODUCT_RAIL_MAX = 12;
/** "Goes well with" shows up to 8 (the `pdp_bought_together` section's cap) and hides below 2. */
export const GOES_WITH_MAX = 8;
export const GOES_WITH_MIN = 2;

export interface ProductRecList {
    kind: NeighborKind;
    source: "list" | "fallback";
    ids: number[];
    sources: Array<NeighborSource | "fallback">;
}

export interface ProductRecs {
    similar: ProductRecList | null;
    also_viewed: ProductRecList | null;
    goes_with: ProductRecList | null;
}

async function one(productId: number, kind: NeighborKind, count: number, minCount?: number): Promise<ProductRecList | null> {
    const result = await relatedProducts({ productId, kind, count, minCount });
    if (result.source === "none" || result.ids.length === 0) return null;
    return { kind: result.kind, source: result.source, ids: result.ids, sources: result.sources };
}

/** One product's three lists (tenant context required; sequential on the request transaction). */
export async function productRecLists(productId: number): Promise<ProductRecs> {
    const similar = await one(productId, "similar", PRODUCT_RAIL_MAX);
    const alsoViewed = await one(productId, "also_viewed", PRODUCT_RAIL_MAX);
    const goesWith = await one(productId, "goes_with", GOES_WITH_MAX, GOES_WITH_MIN);
    return { similar, also_viewed: alsoViewed, goes_with: goesWith };
}
