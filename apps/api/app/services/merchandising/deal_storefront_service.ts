import cache from "@adonisjs/cache/services/main";

import Product from "#models/product";
import { CacheKeys, CacheTags } from "#services/cache_keys";
import { applyStorefrontSort, type ProductQuery } from "#services/catalog/product_listing";
import { DEAL_ENDS_AT_SQL, DISCOUNT_PERCENT_SQL, HAS_LIVE_DEAL_SQL, SALE_ACTIVE_SQL } from "#services/merchandising/catalog_sql";
import { preloadDeals } from "#services/merchandising/deal_rules";
import { readMerchandisingSettings } from "#services/merchandising/merchandising_settings";
import { loadSampleFlags } from "#services/samples/sample_flags";
import { currentTenantId, currentTrx } from "#services/tenant_context";
import ProductTransformer from "#transformers/product_transformer";

/**
 * The storefront deals block (home rail + `/deals` header): curated deals first; when none is live
 * and the shop keeps the fallback on, today's automatic on-sale products; else nothing.
 *
 * - `source: "curated"` — products with a live deal, in the admin's drag-and-drop order; `ends_at`
 *   is the soonest-ending live deal.
 * - `source: "automatic"` — products with a live sale price, soonest-ending sale first; `ends_at`
 *   is the soonest sale end.
 * - `source: "none"` — nothing to show (the rail hides, `/deals` says so).
 *
 * `categories` are the root categories holding at least one of those products, with how many and
 * the biggest discount, for the `/deals` category tabs.
 */

export type DealsSource = "curated" | "automatic" | "none";

export interface DealCategory {
    id: number;
    name: string;
    slug: string | null;
    count: number;
    max_discount: number;
}

export interface StorefrontDeals {
    source: DealsSource;
    ends_at: string | null;
    total: number;
    fallback_enabled: boolean;
    categories: DealCategory[];
    products: ReturnType<ProductTransformer["toObject"]>[];
}

export interface DealsQuery {
    category: number | null;
    limit: number;
}

function inCategory(query: ProductQuery, categoryId: number | null): void {
    if (categoryId === null) return;
    query.whereIn("id", (sub) => sub.select("product_id").from("product_category_links").where("category_id", categoryId));
}

async function countWhere(predicate: string, categoryId: number | null): Promise<number> {
    const query = Product.query()
        .apply((scopes) => scopes.published())
        .whereRaw(predicate);
    inCategory(query, categoryId);
    const row = await query.count("* as total").first();
    return Number((row as unknown as { $extras: { total: number | string } } | null)?.$extras.total ?? 0);
}

async function rootCategories(predicate: string, locale: string): Promise<DealCategory[]> {
    const rows = (await currentTrx().rawQuery(
        `SELECT c.id,
                COALESCE(t.name, tf.name) AS name,
                COALESCE(t.slug, tf.slug) AS slug,
                COUNT(DISTINCT products.id) AS count,
                MAX(${DISCOUNT_PERCENT_SQL}) AS max_discount,
                MIN(c.menu_order) AS menu_order
           FROM products
           JOIN product_category_links l ON l.product_id = products.id
           JOIN product_categories c ON c.id = l.category_id AND c.parent_id IS NULL
      LEFT JOIN product_category_translations t ON t.category_id = c.id AND t.locale = ?
      LEFT JOIN product_category_translations tf ON tf.category_id = c.id AND tf.locale = 'fa'
          WHERE products.status = 'publish' AND products.deleted_at IS NULL AND ${predicate}
       GROUP BY c.id, t.name, tf.name, t.slug, tf.slug
       ORDER BY MIN(c.menu_order), c.id`,
        [locale],
    )) as {
        rows: {
            id: string | number;
            name: string | null;
            slug: string | null;
            count: string | number;
            max_discount: string | number | null;
        }[];
    };
    return rows.rows.map((row) => ({
        id: Number(row.id),
        name: row.name ?? `#${row.id}`,
        slug: row.slug,
        count: Number(row.count),
        max_discount: Math.max(0, Number(row.max_discount ?? 0)),
    }));
}

async function soonest(sql: string, predicate: string): Promise<string | null> {
    const row = (await currentTrx().rawQuery(
        `SELECT MIN(${sql}) AS ends_at FROM products WHERE products.status = 'publish' AND products.deleted_at IS NULL AND ${predicate}`,
    )) as { rows: { ends_at: Date | string | null }[] };
    const value = row.rows[0]?.ends_at ?? null;
    if (value === null) return null;
    return (value instanceof Date ? value : new Date(value)).toISOString();
}

async function build(params: DealsQuery, locale: string, fallbackEnabled: boolean): Promise<StorefrontDeals> {
    const curatedTotal = await countWhere(HAS_LIVE_DEAL_SQL, null);
    let source: DealsSource = "none";
    let predicate = "";
    if (curatedTotal > 0) {
        source = "curated";
        predicate = HAS_LIVE_DEAL_SQL;
    } else if (fallbackEnabled && (await countWhere(SALE_ACTIVE_SQL, null)) > 0) {
        source = "automatic";
        predicate = SALE_ACTIVE_SQL;
    }
    if (source === "none") {
        return { source, ends_at: null, total: 0, fallback_enabled: fallbackEnabled, categories: [], products: [] };
    }

    const query = Product.query()
        .apply((scopes) => scopes.published())
        .whereRaw(predicate)
        .preload("translations")
        .preload("images", (q) => q.preload("media"))
        .preload("inventoryItems")
        .preload("deals", preloadDeals);
    inCategory(query, params.category);
    if (source === "curated") applyStorefrontSort(query, "deal");
    else query.orderByRaw("products.sale_ends_at asc nulls last").orderByRaw(`${DISCOUNT_PERCENT_SQL} desc`);
    query.orderBy("id", "asc").limit(params.limit);
    const products = await query;

    const [total, categories, endsAt] = await Promise.all([
        countWhere(predicate, params.category),
        rootCategories(predicate, locale),
        source === "curated"
            ? soonest(DEAL_ENDS_AT_SQL, predicate)
            : soonest("CASE WHEN products.sale_ends_at > now() THEN products.sale_ends_at END", predicate),
    ]);

    await loadSampleFlags("product", products);
    return {
        source,
        ends_at: endsAt,
        total,
        fallback_enabled: fallbackEnabled,
        categories,
        products: products.map((product) => new ProductTransformer(product, locale).toObject()),
    };
}

/**
 * The cached deals block. The key carries the fallback flag (so flipping it never serves the other
 * answer) and a short TTL bounds how late a deal's start / end shows; every deal write and every
 * order that moves a deal counter busts `merchandisingDeals` and the product tags.
 */
export async function loadStorefrontDeals(params: DealsQuery, locale: string): Promise<StorefrontDeals> {
    const { dealsFallback } = await readMerchandisingSettings();
    const tenantId = currentTenantId();
    return cache.getOrSet({
        key: CacheKeys.merchandising.deals(tenantId, { ...params, fallback: dealsFallback }, locale),
        ttl: "60s",
        tags: [CacheTags.merchandisingDeals(tenantId), CacheTags.catalogProducts(tenantId)],
        factory: () => build(params, locale, dealsFallback),
    });
}
