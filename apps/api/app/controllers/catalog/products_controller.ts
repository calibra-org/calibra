import cache from "@adonisjs/cache/services/main";
import type { HttpContext } from "@adonisjs/core/http";
import { DateTime } from "luxon";

import Product from "#models/product";
import { CacheKeys, CacheTags } from "#services/cache_keys";
import { applyStockStatusFilter, applyStorefrontSort, isStorefrontSort } from "#services/catalog/product_listing";
import { CURRENT_PRICE_SQL, DISCOUNT_PERCENT_SQL, HAS_LIVE_DEAL_SQL, ON_SALE_SQL } from "#services/merchandising/catalog_sql";
import { collectionProductIds } from "#services/merchandising/collection_rules";
import { findPublicCollection } from "#services/merchandising/collection_service";
import { nextDealBoundary, preloadDeals } from "#services/merchandising/deal_rules";
import { currentTenantId, currentTrx } from "#services/tenant_context";
import { collection, paginated, resource } from "#transformers/api_envelope";
import ProductTransformer from "#transformers/product_transformer";
import ProductVariationTransformer from "#transformers/product_variation_transformer";

/** Maps `orderby` query param to the column the storefront sorts by. Unknown values fall back. */
const SORT_COLUMNS: Record<string, string> = {
    menu_order: "menu_order",
    date: "created_at",
    price: "regular_price",
    title: "id",
};

/** Detail payloads expire at the next deal start / end so a cached page never outlives a deal flip. */
const DETAIL_TTL_MS = 5 * 60 * 1000;

/** `include=1,2,3` (WooCommerce Store API style) → up to 100 distinct positive ids, `null` when absent/empty. */
function parseIdList(raw: unknown): number[] | null {
    if (raw === undefined || raw === null || raw === "") return null;
    const parts = Array.isArray(raw) ? raw : String(raw).split(",");
    const ids = [
        ...new Set(parts.map((part) => Number(String(part).trim())).filter((id) => Number.isInteger(id) && id > 0)),
    ].slice(0, 100);
    return ids.length > 0 ? ids.sort((a, b) => a - b) : null;
}

/** Reads one storefront listing parameter: the request's query for `index`, one batch entry for `batch`. */
type ListingInput = (key: string, fallback?: unknown) => unknown;

/** At most this many lists per `GET /products/batch` call (a home page's rails, a landing's tiles). */
const BATCH_MAX_QUERIES = 16;

/**
 * One storefront product list for the given parameters (see `ProductsController.index`): cached under
 * the same key whichever endpoint asked, so a batch entry and the equivalent single call share it.
 */
async function listProducts(input: ListingInput, locale: string) {
    const page = Math.max(1, Number(input("page", 1)) || 1);
    const limit = Math.min(100, Math.max(1, Number(input("limit", 20)) || 20));
    const orderby = String(input("orderby", "menu_order"));
    const order = String(input("order", "asc")).toLowerCase() === "desc" ? "desc" : "asc";

    const filters = {
        page,
        limit,
        orderby,
        order,
        category: input("category") ?? null,
        tag: input("tag") ?? null,
        brand: input("brand") ?? null,
        attribute: input("attribute") ?? null,
        attributeTerm: input("attribute_term") ?? null,
        onSale: input("on_sale") ?? null,
        minPrice: input("min_price") ?? null,
        maxPrice: input("max_price") ?? null,
        stockStatus: input("stock_status") ?? null,
        featured: input("featured") ?? null,
        sort: input("sort") ?? null,
        include: parseIdList(input("include")),
        deal: input("deal") ?? null,
        collection: input("collection") ?? null,
        minDiscount: input("min_discount") ?? null,
    };

    const search = input("search");
    const build = async () => {
        const query = Product.query()
            .apply((scopes) => scopes.published())
            .preload("translations")
            .preload("images", (q) => q.preload("media"))
            .preload("inventoryItems")
            .preload("deals", preloadDeals);

        /**
         * `collection=<slug>`: the public collection's products. With no explicit sort they keep
         * the collection's own order (hand-picked order, or the rule's sort).
         */
        let collectionOrder: number[] | null = null;
        if (filters.collection) {
            const found = await findPublicCollection(String(filters.collection));
            collectionOrder = found ? await collectionProductIds(found) : [];
            if (collectionOrder.length === 0) {
                return { data: [], meta: { page, limit, total: 0, lastPage: 0 } };
            }
            query.whereIn("id", collectionOrder);
        }

        const categoryFilter = filters.category;
        if (categoryFilter) {
            const categoryIds = await resolveSlugsToIds(
                "product_category_translations",
                "category_id",
                String(categoryFilter),
                locale,
            );
            if (categoryIds.length === 0) {
                return { data: [], meta: { page, limit, total: 0, lastPage: 0 } };
            }
            query.whereIn("id", (sub) =>
                sub.select("product_id").from("product_category_links").whereIn("category_id", categoryIds),
            );
        }

        const tagFilter = filters.tag;
        if (tagFilter) {
            const tagIds = await resolveSlugsToIds("product_tag_translations", "tag_id", String(tagFilter), locale);
            if (tagIds.length === 0) {
                return { data: [], meta: { page, limit, total: 0, lastPage: 0 } };
            }
            query.whereIn("id", (sub) => sub.select("product_id").from("product_tag_links").whereIn("tag_id", tagIds));
        }

        const brandFilter = filters.brand;
        if (brandFilter) {
            const brandIds = await resolveSlugsToIds("product_brand_translations", "brand_id", String(brandFilter), locale);
            if (brandIds.length === 0) {
                return { data: [], meta: { page, limit, total: 0, lastPage: 0 } };
            }
            query.whereIn("id", (sub) => sub.select("product_id").from("product_brand_links").whereIn("brand_id", brandIds));
        }

        if (filters.attribute && filters.attributeTerm) {
            const linkIds = await currentTrx()
                .from("product_attribute_links")
                .innerJoin("product_attributes", "product_attribute_links.attribute_id", "product_attributes.id")
                .innerJoin("product_attribute_link_terms", "product_attribute_link_terms.link_id", "product_attribute_links.id")
                .innerJoin(
                    "product_attribute_term_translations",
                    "product_attribute_term_translations.term_id",
                    "product_attribute_link_terms.term_id",
                )
                .where("product_attributes.code", String(filters.attribute))
                .where("product_attribute_term_translations.slug", String(filters.attributeTerm))
                .select("product_attribute_links.product_id as product_id");
            const productIds = linkIds.map((row) => row.product_id);
            if (productIds.length === 0) {
                return { data: [], meta: { page, limit, total: 0, lastPage: 0 } };
            }
            query.whereIn("id", productIds);
        }

        if (filters.onSale) {
            query.whereRaw(ON_SALE_SQL);
        }
        /** `deal=live`: products a curated deal prices right now (product-wide or any variation). */
        if (filters.deal === "live") {
            query.whereRaw(HAS_LIVE_DEAL_SQL);
        }
        if (filters.minDiscount !== null && filters.minDiscount !== undefined && Number(filters.minDiscount) > 0) {
            query.whereRaw(`${DISCOUNT_PERCENT_SQL} >= ?`, [Math.min(99, Math.trunc(Number(filters.minDiscount)))]);
        }
        if (filters.minPrice !== null && filters.minPrice !== undefined) {
            query.whereRaw(`${CURRENT_PRICE_SQL} >= ?`, [Number(filters.minPrice)]);
        }
        if (filters.maxPrice !== null && filters.maxPrice !== undefined) {
            query.whereRaw(`${CURRENT_PRICE_SQL} <= ?`, [Number(filters.maxPrice)]);
        }
        if (filters.stockStatus) {
            applyStockStatusFilter(query, String(filters.stockStatus));
        }
        if (filters.featured) {
            query.where("featured", true);
        }
        if (filters.include !== null) {
            query.whereIn("id", filters.include);
        }
        if (search) {
            const needle = `%${String(search)}%`;
            query.whereIn("id", (sub) => sub.select("product_id").from("product_translations").whereILike("name", needle));
        }

        if (isStorefrontSort(filters.sort)) {
            applyStorefrontSort(query, filters.sort);
        } else if (collectionOrder !== null) {
            query.orderByRaw("array_position(?::bigint[], products.id::bigint)", [collectionOrder]);
        } else if (filters.deal === "live") {
            applyStorefrontSort(query, "deal");
        } else {
            const sortColumn = SORT_COLUMNS[orderby] ?? "menu_order";
            query.orderBy(sortColumn, order as "asc" | "desc");
        }
        query.orderBy("id", "asc");

        const paginator = await query.paginate(page, limit);
        return paginated(ProductTransformer.transform(paginator.all(), locale), paginator);
    };

    if (search) {
        return build();
    }

    return cache.getOrSet({
        key: CacheKeys.catalog.productList(currentTenantId(), filters, locale),
        ttl: "60s",
        tags: [CacheTags.catalogProducts(currentTenantId())],
        factory: build,
    });
}

export default class ProductsController {
    /**
     * `GET /api/v1/products` — paginated, filtered storefront product list. Query parameters mirror
     * WooCommerce Store API (category, tag, brand, attribute, attribute_term, on_sale, min_price,
     * max_price, stock_status, featured, search, orderby, order, page, per_page). Results are
     * always restricted to `status=publish` and `deleted_at IS NULL`.
     *
     * Results are cached under `catalog:products:list:<hash>:<locale>` with a 60s TTL and a 24h
     * grace window. Search queries skip the cache (long-tail keys would explode the keyspace).
     */
    async index(ctx: HttpContext) {
        return listProducts((key, fallback) => ctx.request.input(key, fallback), ctx.i18n.locale);
    }

    /**
     * `GET /api/v1/products/batch?q=<query>&q=<query>…` — several product lists in one round trip:
     * each `q` is a URL-encoded `GET /products` query string (same parameters, same cache entries,
     * except `search`, which is ignored: search lists stay live and single). The response keeps the
     * request's order, one `{ data, meta }` per `q`. A page that needs eight category rails or two
     * price probes pays one HTTP hop and one tenant transaction instead of one per list.
     */
    async batch(ctx: HttpContext) {
        const raw = ctx.request.input("q");
        const queries = (Array.isArray(raw) ? raw : raw === undefined || raw === null ? [] : [raw]).map(String);
        if (queries.length === 0 || queries.length > BATCH_MAX_QUERIES) {
            return ctx.response.status(422).json({
                errors: [
                    {
                        message: `Pass between 1 and ${BATCH_MAX_QUERIES} q parameters`,
                        rule: "batch",
                        field: "q",
                        meta: { max: BATCH_MAX_QUERIES },
                    },
                ],
            });
        }
        const locale = ctx.i18n.locale;
        const data = [];
        for (const query of queries) {
            const params = new URLSearchParams(query);
            params.delete("search");
            data.push(await listProducts((key, fallback) => params.get(key) ?? fallback, locale));
        }
        return { data };
    }

    /**
     * `GET /api/v1/products/:slug` — single product resolved by **localized slug**. Joins
     * `product_translations` on the active locale, returns 404 if no row matches that locale or
     * `deleted_at` is set. Includes variations + images + attribute links eager-loaded.
     *
     * Slug → id resolution happens outside the cache so the cached payload is keyed by `product_id`
     * (via the `catalog:product:<id>` tag, which lets `CatalogWriter` invalidate one product
     * without touching the rest of the catalog).
     */
    async show(ctx: HttpContext) {
        const slug = ctx.params.slug;
        const locale = ctx.i18n.locale;

        const translation = await currentTrx()
            .from("product_translations")
            .where("locale", locale)
            .where("slug", slug)
            .select("product_id")
            .first();

        /**
         * Slugs are per-locale, so a storefront switching language mid-page cannot know the other
         * locale's slug. A purely numeric ref that matches no slug is therefore read as the product
         * id — the storefront's language switch links `/products/{id}` and redirects to the
         * localized slug from the response.
         */
        if (!translation && !/^\d+$/.test(String(slug))) {
            return ctx.response.status(404).json({ error: "product_not_found" });
        }

        const productId = translation ? Number(translation.product_id) : Number(slug);
        const cached = await cache.getOrSet({
            key: CacheKeys.catalog.productDetail(currentTenantId(), productId, locale),
            ttl: "5m",
            tags: [CacheTags.catalogProducts(currentTenantId()), CacheTags.catalogProduct(currentTenantId(), productId)],
            factory: async (ctx) => {
                const product = await Product.query()
                    .where("id", productId)
                    .apply((scopes) => scopes.notTrashed())
                    .preload("translations")
                    .preload("images", (q) => q.preload("media"))
                    .preload("variations", (q) => q.preload("translations").preload("attributePins"))
                    .preload("attributeLinks", (q) => q.preload("terms"))
                    .preload("customAttributes", (q) => q.orderBy("position"))
                    .preload("categories", (q) => q.preload("translations"))
                    .preload("tags", (q) => q.preload("translations"))
                    .preload("brands", (q) => q.preload("translations"))
                    .preload("inventoryItems")
                    .preload("deals", preloadDeals)
                    .preload("crossSells", (q) => q.where("status", "publish").whereNull("deleted_at"))
                    .preload("upsells", (q) => q.where("status", "publish").whereNull("deleted_at"))
                    .first();

                if (!product || product.status !== "publish") {
                    return null;
                }

                const boundary = nextDealBoundary(product.deals ?? []);
                if (boundary !== null) {
                    const untilFlip = Math.max(1000, boundary.toMillis() - DateTime.utc().toMillis());
                    if (untilFlip < DETAIL_TTL_MS) ctx.setOptions({ ttl: untilFlip });
                }

                return resource(ProductTransformer.transform(product, locale).useVariant("forDetail"));
            },
        });

        if (cached === null) {
            return ctx.response.status(404).json({ error: "product_not_found" });
        }

        return cached;
    }

    /** `GET /api/v1/products/:id/variations` — list of variations for a product. */
    async variations(ctx: HttpContext) {
        const productId = Number(ctx.params.id);
        const locale = ctx.i18n.locale;

        const cached = await cache.getOrSet({
            key: CacheKeys.catalog.productVariations(currentTenantId(), productId, locale),
            ttl: "5m",
            tags: [CacheTags.catalogProduct(currentTenantId(), productId)],
            factory: async () => {
                const product = await Product.query()
                    .where("id", productId)
                    .apply((scopes) => scopes.notTrashed())
                    .preload("deals", preloadDeals)
                    .first();
                if (!product) return null;
                const variations = await product
                    .related("variations")
                    .query()
                    .preload("translations")
                    .preload("attributePins")
                    .orderBy("menu_order", "asc")
                    .orderBy("id", "asc");
                return collection(ProductVariationTransformer.transform(variations, locale, product.deals));
            },
        });

        if (cached === null) {
            return ctx.response.status(404).json({ error: "product_not_found" });
        }
        return cached;
    }
}

async function resolveSlugsToIds(table: string, idColumn: string, slugOrId: string, locale: string): Promise<number[]> {
    const value = String(slugOrId);
    if (/^\d+$/.test(value)) {
        return [Number(value)];
    }
    const rows = await currentTrx().from(table).where("locale", locale).where("slug", value).select(idColumn);
    return rows.map((row) => Number(row[idColumn]));
}
