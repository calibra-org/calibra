import type Product from "#models/product";
import {
    CURRENT_PRICE_SQL,
    DEAL_ENDS_AT_SQL,
    DEAL_POSITION_SQL,
    DISCOUNT_PERCENT_SQL,
} from "#services/merchandising/catalog_sql";

/**
 * Storefront listing building blocks shared by `GET /products` and the collection rules, so a rule
 * collection and the listing it links to filter and sort the same way.
 */

export type ProductQuery = ReturnType<typeof Product.query>;

/** The storefront `sort` vocabulary documented in `storefront.v1.yaml`. */
export type StorefrontSort =
    | "featured"
    | "price_asc"
    | "price_desc"
    | "newest"
    | "oldest"
    | "popularity"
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
    "discount",
    "deal",
    "deal_ending",
]);

export function isStorefrontSort(value: unknown): value is StorefrontSort {
    return typeof value === "string" && STOREFRONT_SORTS.has(value);
}

/**
 * Wire values of the `stock_status` filter → `inventory_items.stock_status` values. The documented
 * wire form is snake_case (`in_stock`); the raw column values are accepted too.
 */
const STOCK_STATUS_WIRE: Record<string, string> = {
    in_stock: "instock",
    out_of_stock: "outofstock",
    on_backorder: "onbackorder",
    instock: "instock",
    outofstock: "outofstock",
    onbackorder: "onbackorder",
};

/**
 * Narrow the listing by stock state. A product with no inventory row is unmanaged and always
 * purchasable (the cart's `assertInStock` semantic), so `in_stock` keeps it alongside products with
 * at least one buyable row (in stock or on backorder); `out_of_stock` keeps managed products none of
 * whose rows can be bought.
 */
export function applyStockStatusFilter(query: ProductQuery, wire: string): void {
    const status = STOCK_STATUS_WIRE[wire];
    if (!status) return;
    if (status === "instock") {
        query.where((q) => {
            q.whereNotIn("id", (sub) => sub.select("product_id").from("inventory_items")).orWhereIn("id", (sub) =>
                sub.select("product_id").from("inventory_items").whereIn("stock_status", ["instock", "onbackorder"]),
            );
        });
        return;
    }
    if (status === "outofstock") {
        query
            .whereIn("id", (sub) => sub.select("product_id").from("inventory_items"))
            .whereNotIn("id", (sub) =>
                sub.select("product_id").from("inventory_items").whereIn("stock_status", ["instock", "onbackorder"]),
            );
        return;
    }
    query.whereIn("id", (sub) => sub.select("product_id").from("inventory_items").where("stock_status", status));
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
            query.orderByRaw(`${CURRENT_PRICE_SQL} ${sort === "price_asc" ? "asc" : "desc"} nulls last`);
            return;
        case "newest":
        case "oldest":
            query.orderBy("created_at", sort === "newest" ? "desc" : "asc");
            return;
        case "popularity":
            query.orderByRaw(
                "(select count(*) from product_reviews where product_reviews.product_id = products.id and product_reviews.status = 'approved') desc",
            );
            return;
        case "discount":
            query.orderByRaw(`${DISCOUNT_PERCENT_SQL} desc nulls last`);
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
