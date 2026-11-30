import cache from "@adonisjs/cache/services/main";
import type { HttpContext } from "@adonisjs/core/http";

import Product from "#models/product";
import { CacheKeys, CacheTags } from "#services/cache_keys";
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

/**
 * The price a shopper pays right now: the sale price when one is set, else the regular price. Used
 * by the price-range filter and the `price_asc` / `price_desc` sorts so they agree with the
 * `effective_price` the cards display.
 */
/**
 * A product's sale is live: a sale price AND now inside its window (an open end counts as open) —
 * the same rule as `resolvePrice()`, so `on_sale=1`, price filters and price sorts agree with the
 * `on_sale` / `effective_price` the payload reports. A sale price whose window ended is not a sale.
 */
const SALE_ACTIVE_SQL =
    "(products.sale_price IS NOT NULL AND (products.sale_starts_at IS NULL OR products.sale_starts_at <= now()) AND (products.sale_ends_at IS NULL OR products.sale_ends_at >= now()))";
const CURRENT_PRICE_SQL = `(CASE WHEN ${SALE_ACTIVE_SQL} THEN products.sale_price ELSE products.regular_price END)`;

/** The storefront `sort` vocabulary documented in `storefront.v1.yaml`. */
type StorefrontSort = "featured" | "price_asc" | "price_desc" | "newest" | "oldest" | "popularity";
const STOREFRONT_SORTS: ReadonlySet<string> = new Set<StorefrontSort>([
    "featured",
    "price_asc",
    "price_desc",
    "newest",
    "oldest",
    "popularity",
]);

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

type ProductQuery = ReturnType<typeof Product.query>;

/**
 * Narrow the listing by stock state. A product with no inventory row is unmanaged and always
 * purchasable (the cart's `assertInStock` semantic), so `in_stock` keeps it alongside products with
 * at least one buyable row (in stock or on backorder); `out_of_stock` keeps managed products none of
 * whose rows can be bought.
 */
function applyStockStatusFilter(query: ProductQuery, wire: string): void {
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

/** Apply one of the documented storefront sorts. `featured` puts featured products first, newest next. */
function applyStorefrontSort(query: ProductQuery, sort: StorefrontSort): void {
    if (sort === "price_asc" || sort === "price_desc") {
        query.orderByRaw(`${CURRENT_PRICE_SQL} ${sort === "price_asc" ? "asc" : "desc"} nulls last`);
        return;
    }
    if (sort === "newest" || sort === "oldest") {
        query.orderBy("created_at", sort === "newest" ? "desc" : "asc");
        return;
    }
    if (sort === "popularity") {
        query.orderByRaw(
            "(select count(*) from product_reviews where product_reviews.product_id = products.id and product_reviews.status = 'approved') desc",
        );
        return;
    }
    query.orderBy("featured", "desc").orderBy("created_at", "desc");
}

/** `include=1,2,3` (WooCommerce Store API style) → up to 100 distinct positive ids, `null` when absent/empty. */
function parseIdList(raw: unknown): number[] | null {
    if (raw === undefined || raw === null || raw === "") return null;
    const parts = Array.isArray(raw) ? raw : String(raw).split(",");
    const ids = [
        ...new Set(parts.map((part) => Number(String(part).trim())).filter((id) => Number.isInteger(id) && id > 0)),
    ].slice(0, 100);
    return ids.length > 0 ? ids.sort((a, b) => a - b) : null;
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
        const { request } = ctx;
        const locale = ctx.i18n.locale;
        const page = Math.max(1, Number(request.input("page", 1)) || 1);
        const limit = Math.min(100, Math.max(1, Number(request.input("limit", 20)) || 20));
        const orderby = String(request.input("orderby", "menu_order"));
        const order = String(request.input("order", "asc")).toLowerCase() === "desc" ? "desc" : "asc";

        const filters = {
            page,
            limit,
            orderby,
            order,
            category: request.input("category") ?? null,
            tag: request.input("tag") ?? null,
            brand: request.input("brand") ?? null,
            attribute: request.input("attribute") ?? null,
            attributeTerm: request.input("attribute_term") ?? null,
            onSale: request.input("on_sale") ?? null,
            minPrice: request.input("min_price") ?? null,
            maxPrice: request.input("max_price") ?? null,
            stockStatus: request.input("stock_status") ?? null,
            featured: request.input("featured") ?? null,
            sort: request.input("sort") ?? null,
            include: parseIdList(request.input("include")),
        };

        const search = request.input("search");
        const build = async () => {
            const query = Product.query()
                .apply((scopes) => scopes.published())
                .preload("translations")
                .preload("images", (q) => q.preload("media"))
                .preload("inventoryItems");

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
                    .innerJoin(
                        "product_attribute_link_terms",
                        "product_attribute_link_terms.link_id",
                        "product_attribute_links.id",
                    )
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
                query.whereRaw(SALE_ACTIVE_SQL);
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

            if (filters.sort && STOREFRONT_SORTS.has(String(filters.sort))) {
                applyStorefrontSort(query, String(filters.sort) as StorefrontSort);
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
            factory: async () => {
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
                    .preload("crossSells", (q) => q.where("status", "publish").whereNull("deleted_at"))
                    .preload("upsells", (q) => q.where("status", "publish").whereNull("deleted_at"))
                    .first();

                if (!product || product.status !== "publish") {
                    return null;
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
                    .first();
                if (!product) return null;
                const variations = await product
                    .related("variations")
                    .query()
                    .preload("translations")
                    .preload("attributePins")
                    .orderBy("menu_order", "asc")
                    .orderBy("id", "asc");
                return collection(ProductVariationTransformer.transform(variations, locale));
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
