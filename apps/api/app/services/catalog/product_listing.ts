import type Product from "#models/product";
import { type StockStatus, whereProductStockStatus } from "#services/catalog/stock_availability";
import {
    LISTED_PRICE_SQL,
    DEAL_ENDS_AT_SQL,
    DEAL_POSITION_SQL,
    LISTED_DISCOUNT_PERCENT_SQL,
} from "#services/merchandising/catalog_sql";

/**
 * Storefront listing building blocks shared by `GET /products` and the collection rules, so a rule
 * collection and the listing it links to filter and sort the same way.
 */

export type ProductQuery = ReturnType<typeof Product.query>;

/** The product's frozen `popularity_rank` (one primary-key lookup; `null` when not ranked yet). */
export const POPULARITY_RANK_SQL =
    "(SELECT ps.popularity_rank FROM product_stats ps WHERE ps.tenant_id = products.tenant_id AND ps.product_id = products.id)";

/**
 * The product's trend score (`product_stats.trend`, `#services/recs/trending`): 0 below the
 * distinct-visitor gate, so only real "Trending this week" items are positive.
 */
export const TREND_SQL =
    "(SELECT ps.trend FROM product_stats ps WHERE ps.tenant_id = products.tenant_id AND ps.product_id = products.id)";

/** The storefront `sort` vocabulary documented in `storefront.v1.yaml`. */
export type StorefrontSort =
    | "featured"
    | "price_asc"
    | "price_desc"
    | "newest"
    | "oldest"
    | "popularity"
    | "trending"
    | "discount"
    | "deal"
    | "deal_ending";

export const STOREFRONT_SORTS: ReadonlySet<string> = new Set<StorefrontSort>([
    "featured",
    "price_asc",
    "price_desc",
    "newest",
    "oldest",
    "popularity",
    "trending",
    "discount",
    "deal",
    "deal_ending",
]);

export function isStorefrontSort(value: unknown): value is StorefrontSort {
    return typeof value === "string" && STOREFRONT_SORTS.has(value);
}

/**
 * Wire values of the `stock_status` filter → product-level statuses (`products.stock_status`, see
 * `#services/catalog/stock_availability`). The documented wire form is snake_case (`in_stock`); the
 * raw column values are accepted too. `in_stock` means "can be bought": in stock or on backorder,
 * including unmanaged products; `out_of_stock` is the product-level sold-out state.
 */
const STOCK_STATUS_WIRE: Record<string, StockStatus[]> = {
    in_stock: ["instock", "onbackorder"],
    out_of_stock: ["outofstock"],
    on_backorder: ["onbackorder"],
    instock: ["instock", "onbackorder"],
    outofstock: ["outofstock"],
    onbackorder: ["onbackorder"],
};

/** Narrow the listing by the product's stock state. Unknown wire values are ignored. */
export function applyStockStatusFilter(query: ProductQuery, wire: string): void {
    const statuses = STOCK_STATUS_WIRE[wire];
    if (statuses) whereProductStockStatus(query, statuses);
}

/**
 * Apply one of the documented storefront sorts. `featured` puts featured products first, newest
 * next; `discount` is the biggest discount first; `deal` is the admin's drag-and-drop deal order and
 * `deal_ending` the deal ending soonest (products without a live deal last).
 */
export function applyStorefrontSort(query: ProductQuery, sort: StorefrontSort): void {
    switch (sort) {
        case "price_asc":
        case "price_desc":
            query.orderByRaw(`${LISTED_PRICE_SQL} ${sort === "price_asc" ? "asc" : "desc"} nulls last`);
            return;
        case "newest":
        case "oldest":
            query.orderBy("created_at", sort === "newest" ? "desc" : "asc");
            return;
        case "popularity":
            /**
             * The nightly frozen best-seller rank (`product_stats.popularity_rank`, `#services/recs/popularity`):
             * units sold per distinct buyer, or engagement while sales are thin. A product the last run has
             * not ranked yet (new, or before the first run after a restore) sorts after the ranked ones, by
             * its approved-review count; the caller's final `id` tie-break keeps pages stable.
             */
            query.orderByRaw(`${POPULARITY_RANK_SQL} asc nulls last`).orderBy("products.review_count", "desc");
            return;
        case "trending":
            /**
             * "Trending this week" (W16, rails only): only items whose trend score passed its
             * distinct-visitor gate, the highest first, ties by the best-seller rank. Not a listing
             * sort: the score refreshes hourly for big shops, so pages would shift (§4.3).
             */
            query
                .whereRaw(`${TREND_SQL} > 0`)
                .orderByRaw(`${TREND_SQL} desc`)
                .orderByRaw(`${POPULARITY_RANK_SQL} asc nulls last`);
            return;
        case "discount":
            query.orderByRaw(`${LISTED_DISCOUNT_PERCENT_SQL} desc nulls last`);
            return;
        case "deal":
            query.orderByRaw(`${DEAL_POSITION_SQL} asc nulls last`).orderByRaw(`${DEAL_ENDS_AT_SQL} asc nulls last`);
            return;
        case "deal_ending":
            query.orderByRaw(`${DEAL_ENDS_AT_SQL} asc nulls last`);
            return;
        default:
            query.orderBy("featured", "desc").orderBy("created_at", "desc");
    }
}
