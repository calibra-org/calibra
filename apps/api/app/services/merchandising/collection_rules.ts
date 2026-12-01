import type Collection from "#models/collection";
import CollectionProduct from "#models/collection_product";
import Product from "#models/product";
import { applyStockStatusFilter, applyStorefrontSort, type ProductQuery } from "#services/catalog/product_listing";
import {
    HAS_LIVE_DEAL_SQL,
    LISTED_DISCOUNT_PERCENT_SQL,
    LISTED_PRICE_SQL,
    ON_SALE_SQL,
} from "#services/merchandising/catalog_sql";

/**
 * A rule collection's filter set: a small whitelist mapped onto the same SQL the storefront listing
 * uses (`#services/catalog/product_listing` + `catalog_sql`), so "N products match" in the admin,
 * the collection page and `GET /products?collection=` always agree. Money bounds are Rial minor units.
 */
export interface CollectionRules {
    category_ids: number[];
    brand_ids: number[];
    tag_ids: number[];
    attribute_term_ids: number[];
    min_price: number | null;
    max_price: number | null;
    /** Whole percent off the regular price (deal or sale), e.g. 30 → "30% off or more". */
    min_discount: number | null;
    featured: boolean;
    in_stock: boolean;
    on_deal: boolean;
    on_sale: boolean;
    sort: CollectionRuleSort;
    limit: number;
}

export const COLLECTION_RULE_SORTS = [
    "featured",
    "newest",
    "price_asc",
    "price_desc",
    "popularity",
    "discount",
    "deal_ending",
] as const;
export type CollectionRuleSort = (typeof COLLECTION_RULE_SORTS)[number];

export const DEFAULT_RULE_LIMIT = 24;
export const MAX_RULE_LIMIT = 200;

function idList(value: unknown): number[] {
    if (!Array.isArray(value)) return [];
    return [...new Set(value.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))];
}

function optionalInt(value: unknown, min: number, max: number): number | null {
    if (value === null || value === undefined || value === "") return null;
    const n = Number(value);
    if (!Number.isFinite(n)) return null;
    return Math.min(max, Math.max(min, Math.trunc(n)));
}

/** Reads a stored (or submitted) rule object into its canonical shape; unknown keys are dropped. */
export function normalizeRules(raw: unknown): CollectionRules {
    const input = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    const sort = COLLECTION_RULE_SORTS.includes(input.sort as CollectionRuleSort)
        ? (input.sort as CollectionRuleSort)
        : "featured";
    return {
        category_ids: idList(input.category_ids),
        brand_ids: idList(input.brand_ids),
        tag_ids: idList(input.tag_ids),
        attribute_term_ids: idList(input.attribute_term_ids),
        min_price: optionalInt(input.min_price, 0, Number.MAX_SAFE_INTEGER),
        max_price: optionalInt(input.max_price, 0, Number.MAX_SAFE_INTEGER),
        min_discount: optionalInt(input.min_discount, 1, 99),
        featured: input.featured === true,
        in_stock: input.in_stock === true,
        on_deal: input.on_deal === true,
        on_sale: input.on_sale === true,
        sort,
        limit: optionalInt(input.limit, 1, MAX_RULE_LIMIT) ?? DEFAULT_RULE_LIMIT,
    };
}

/** Applies the rule's filters (not its sort / limit) to a published-products query. */
export function applyRuleFilters(query: ProductQuery, rules: CollectionRules): void {
    if (rules.category_ids.length > 0) {
        query.whereIn("id", (sub) =>
            sub.select("product_id").from("product_category_links").whereIn("category_id", rules.category_ids),
        );
    }
    if (rules.brand_ids.length > 0) {
        query.whereIn("id", (sub) => sub.select("product_id").from("product_brand_links").whereIn("brand_id", rules.brand_ids));
    }
    if (rules.tag_ids.length > 0) {
        query.whereIn("id", (sub) => sub.select("product_id").from("product_tag_links").whereIn("tag_id", rules.tag_ids));
    }
    if (rules.attribute_term_ids.length > 0) {
        query.whereIn("id", (sub) =>
            sub
                .select("product_attribute_links.product_id")
                .from("product_attribute_links")
                .innerJoin("product_attribute_link_terms", "product_attribute_link_terms.link_id", "product_attribute_links.id")
                .whereIn("product_attribute_link_terms.term_id", rules.attribute_term_ids),
        );
    }
    if (rules.min_price !== null) query.whereRaw(`${LISTED_PRICE_SQL} >= ?`, [rules.min_price]);
    if (rules.max_price !== null) query.whereRaw(`${LISTED_PRICE_SQL} <= ?`, [rules.max_price]);
    if (rules.min_discount !== null) query.whereRaw(`${LISTED_DISCOUNT_PERCENT_SQL} >= ?`, [rules.min_discount]);
    if (rules.featured) query.where("featured", true);
    if (rules.in_stock) applyStockStatusFilter(query, "in_stock");
    if (rules.on_deal) query.whereRaw(HAS_LIVE_DEAL_SQL);
    if (rules.on_sale) query.whereRaw(ON_SALE_SQL);
}

/** The product ids a rule selects right now, in the rule's order, capped at its limit. */
export async function ruleProductIds(rules: CollectionRules): Promise<number[]> {
    const query = Product.query().apply((scopes) => scopes.published());
    applyRuleFilters(query, rules);
    applyStorefrontSort(query, rules.sort);
    query.orderBy("id", "asc").limit(rules.limit).select("id");
    const rows = await query;
    return rows.map((row) => Number(row.id));
}

/** How many published products a rule matches before its limit (the admin's live "N match"). */
export async function ruleMatchCount(rules: CollectionRules): Promise<number> {
    const query = Product.query().apply((scopes) => scopes.published());
    applyRuleFilters(query, rules);
    const row = await query.count("* as total").first();
    return Number((row as unknown as { $extras: { total: number | string } } | null)?.$extras.total ?? 0);
}

/**
 * A collection's product ids in display order: the hand-picked order of a manual collection, or a
 * rule's evaluation. Unpublished items are filtered later by the listing query itself.
 */
export async function collectionProductIds(collection: Collection): Promise<number[]> {
    if (collection.type === "rule") return ruleProductIds(normalizeRules(collection.rules));
    const rows = await CollectionProduct.query()
        .where("collection_id", Number(collection.id))
        .orderBy("position", "asc")
        .orderBy("id", "asc")
        .select("product_id");
    return rows.map((row) => Number(row.productId));
}
