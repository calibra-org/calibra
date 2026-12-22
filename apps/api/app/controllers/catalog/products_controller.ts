import cache from "@adonisjs/cache/services/main";
import type { HttpContext } from "@adonisjs/core/http";
import { DateTime } from "luxon";

import Product from "#models/product";
import { CacheKeys, CacheTags } from "#services/cache_keys";
import {
    applyStockStatusFilter,
    applyStorefrontSort,
    isStorefrontSort,
    type ProductQuery,
} from "#services/catalog/product_listing";
import {
    HAS_LIVE_DEAL_SQL,
    LISTED_DISCOUNT_PERCENT_SQL,
    LISTED_PRICE_SQL,
    ON_SALE_SQL,
} from "#services/merchandising/catalog_sql";
import { collectionProductIds } from "#services/merchandising/collection_rules";
import { findPublicCollection } from "#services/merchandising/collection_service";
import { nextDealBoundary, preloadDeals } from "#services/merchandising/deal_rules";
import { currentRankedBy } from "#services/recs/popularity";
import { productRecLists } from "#services/recs/product_lists";
import { recordSearch } from "#services/recs/search_terms";
import { loadSampleFlags } from "#services/samples/sample_flags";
import { alternatesSql, queryAlternates } from "#services/search/aliases";
import { searchProductIds } from "#services/search/product_search";
import { likeNeedles, searchQuery } from "#services/search/text";
import { currentTenantId, currentTrx, ensureTenantTrx } from "#services/tenant_context";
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
export type ListingInput = (key: string, fallback?: unknown) => unknown;

/** At most this many lists per `GET /products/batch` call (a home page's rails, a landing's tiles). */
const BATCH_MAX_QUERIES = 16;

/** A `ListingInput` over the request's query string. */
function requestInput(request: HttpContext["request"]): ListingInput {
    return (key, fallback) => request.input(key, fallback);
}

/** The listing filters shared by `GET /products` and `GET /products/facets` (everything but paging and order). */
function readListingFilters(input: ListingInput) {
    return {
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
        include: parseIdList(input("include")),
        deal: input("deal") ?? null,
        collection: input("collection") ?? null,
        minDiscount: input("min_discount") ?? null,
    };
}

type ListingFilters = ReturnType<typeof readListingFilters>;

/**
 * Narrow a published-products query by the listing filters. Returns `null` when a filter already
 * proves the result empty (unknown slug, empty collection), else the collection's own order when a
 * `collection` filter applies (the default sort for it).
 */
async function applyListingFilters(
    query: ProductQuery,
    filters: ListingFilters,
    search: string | null,
    locale: string,
): Promise<{ collectionOrder: number[] | null; relevanceOrder: number[] | null } | null> {
    /**
     * `collection=<slug>`: the public collection's products. With no explicit sort they keep the
     * collection's own order (hand-picked order, or the rule's sort).
     */
    let collectionOrder: number[] | null = null;
    if (filters.collection) {
        const found = await findPublicCollection(String(filters.collection));
        collectionOrder = found ? await collectionProductIds(found) : [];
        if (collectionOrder.length === 0) return null;
        query.whereIn("products.id", collectionOrder);
    }

    if (filters.category) {
        const categoryIds = await resolveSlugsToIds(
            "product_category_translations",
            "category_id",
            String(filters.category),
            locale,
        );
        if (categoryIds.length === 0) return null;
        query.whereIn("products.id", (sub) =>
            sub.select("product_id").from("product_category_links").whereIn("category_id", categoryIds),
        );
    }

    if (filters.tag) {
        const tagIds = await resolveSlugsToIds("product_tag_translations", "tag_id", String(filters.tag), locale);
        if (tagIds.length === 0) return null;
        query.whereIn("products.id", (sub) => sub.select("product_id").from("product_tag_links").whereIn("tag_id", tagIds));
    }

    if (filters.brand) {
        const brandIds = await resolveSlugsToIds("product_brand_translations", "brand_id", String(filters.brand), locale);
        if (brandIds.length === 0) return null;
        query.whereIn("products.id", (sub) => sub.select("product_id").from("product_brand_links").whereIn("brand_id", brandIds));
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
        if (productIds.length === 0) return null;
        query.whereIn("products.id", productIds);
    }

    if (filters.onSale) {
        query.whereRaw(ON_SALE_SQL);
    }
    /** `deal=live`: products a curated deal prices right now (product-wide or any variation). */
    if (filters.deal === "live") {
        query.whereRaw(HAS_LIVE_DEAL_SQL);
    }
    if (filters.minDiscount !== null && filters.minDiscount !== undefined && Number(filters.minDiscount) > 0) {
        query.whereRaw(`${LISTED_DISCOUNT_PERCENT_SQL} >= ?`, [Math.min(99, Math.trunc(Number(filters.minDiscount)))]);
    }
    if (filters.minPrice !== null && filters.minPrice !== undefined) {
        query.whereRaw(`${LISTED_PRICE_SQL} >= ?`, [Number(filters.minPrice)]);
    }
    if (filters.maxPrice !== null && filters.maxPrice !== undefined) {
        query.whereRaw(`${LISTED_PRICE_SQL} <= ?`, [Number(filters.maxPrice)]);
    }
    if (filters.stockStatus) {
        applyStockStatusFilter(query, String(filters.stockStatus));
    }
    if (filters.featured) {
        query.where("products.featured", true);
    }
    if (filters.include !== null) {
        query.whereIn("products.id", filters.include);
    }
    /**
     * `search`: the shop's Meilisearch index (typo-tolerant, relevance-ranked) narrows the list to its
     * matches and hands back their relevance order; when it cannot answer, Postgres `ILIKE` over the
     * name, slug and sku does (no ranking), plus every word in its other-script spellings
     * (`#services/search/aliases`).
     */
    let relevanceOrder: number[] | null = null;
    if (search) {
        const folded = searchQuery(search);
        const hits = folded === "" ? null : await searchProductIds(currentTenantId(), folded);
        if (hits !== null) {
            if (hits.length === 0) return null;
            relevanceOrder = hits;
            query.whereIn("products.id", hits);
        } else {
            /** Capped and with `%` / `_` escaped: the shopper's text is matched literally. */
            const needles = likeNeedles(search);
            if (needles.length === 0) return null;
            /** Every word in any of its cross-script spellings ("آیفون 16" finds "iPhone 16"), in one translation. */
            const alternates = queryAlternates(search);
            const crossScript = alternates ? alternatesSql(["name", "slug"], alternates) : null;
            query.where((outer) => {
                outer
                    .whereIn("products.id", (sub) => {
                        sub.select("product_id").from("product_translations");
                        sub.where((inner) => {
                            for (const needle of needles) inner.orWhereILike("name", needle).orWhereILike("slug", needle);
                            if (crossScript) inner.orWhereRaw(crossScript.sql, crossScript.bindings);
                        });
                    })
                    .orWhere((inner) => {
                        for (const needle of needles) inner.orWhereILike("products.sku", needle);
                    });
            });
        }
    }
    return { collectionOrder, relevanceOrder };
}

/** The locales a translation fallback can land on (`pickTranslation`: requested → fa → en). */
/** The first page's searchable texts (name, slug, SKU) for the "found every word" check of `recordSearch`. */
function resultTexts(rows: unknown): string[] {
    if (!Array.isArray(rows)) return [];
    const texts: string[] = [];
    for (const row of rows as Array<Record<string, unknown>>) {
        for (const field of ["name", "slug", "sku"]) {
            const value = row?.[field];
            if (typeof value === "string" && value.length > 0) texts.push(field === "slug" ? value.replace(/-/g, " ") : value);
        }
    }
    return texts;
}

function fallbackLocales(locale: string): string[] {
    return [...new Set([locale, "fa", "en"])];
}

/**
 * One storefront product list for the given parameters (see `ProductsController.index`): cached under
 * the same key whichever endpoint asked, so a batch entry and the equivalent single call share it.
 */
export async function listProducts(input: ListingInput, locale: string) {
    const page = Math.max(1, Number(input("page", 1)) || 1);
    const limit = Math.min(100, Math.max(1, Number(input("limit", 20)) || 20));
    const orderby = String(input("orderby", "menu_order"));
    const order = String(input("order", "asc")).toLowerCase() === "desc" ? "desc" : "asc";
    const card = input("fields") === "card";

    const listing = readListingFilters(input);
    const filters = {
        page,
        limit,
        orderby,
        order,
        ...listing,
        sort: input("sort") ?? null,
        fields: card ? "card" : null,
    };

    const rawSearch = input("search");
    const search = rawSearch === undefined || rawSearch === null || rawSearch === "" ? null : String(rawSearch);
    const build = async () => {
        const query = Product.query().apply((scopes) => scopes.published());
        if (card) {
            query.preload("translations", (q) =>
                q.whereIn("locale", fallbackLocales(locale)).select("product_id", "locale", "name", "slug"),
            );
        } else {
            query.preload("translations");
        }
        query
            .preload("images", (q) => q.preload("media"))
            .preload("inventoryItems")
            .preload("deals", preloadDeals);

        const applied = await applyListingFilters(query, listing, search, locale);
        if (applied === null) {
            return { data: [], meta: { page, limit, total: 0, lastPage: 0 } };
        }

        if (isStorefrontSort(filters.sort)) {
            applyStorefrontSort(query, filters.sort);
        } else if (applied.relevanceOrder !== null && input("orderby") === undefined) {
            query.orderByRaw("array_position(?::bigint[], products.id::bigint)", [applied.relevanceOrder]);
        } else if (applied.collectionOrder !== null) {
            query.orderByRaw("array_position(?::bigint[], products.id::bigint)", [applied.collectionOrder]);
        } else if (listing.deal === "live") {
            applyStorefrontSort(query, "deal");
        } else {
            const sortColumn = SORT_COLUMNS[orderby] ?? "menu_order";
            query.orderBy(sortColumn, order as "asc" | "desc");
        }
        query.orderBy("id", "asc");

        const paginator = await query.paginate(page, limit);
        await loadSampleFlags("product", paginator.all());
        const rows = ProductTransformer.transform(paginator.all(), locale);
        const list = await paginated(card ? rows.useVariant("forCard") : rows, paginator);
        /** Which basis the `popularity` rank used, so a rail can title itself honestly (D11). */
        if (filters.sort === "popularity") return { ...list, meta: { ...list.meta, ranked_by: await currentRankedBy() } };
        return list;
    };

    if (search !== null) {
        await ensureTenantTrx();
        const list = await build();
        /**
         * The shop's search terms, aggregated per day (W14, `#services/recs/search_terms`): once per
         * first page, never with anything about the shopper; queries with phone numbers or emails are
         * dropped before they are stored.
         */
        if (page === 1) await recordSearch(search, resultTexts(list.data));
        return list;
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
     * `fields=card` returns the slim card projection (`ProductTransformer.forCard`) and loads only the
     * translations a card can show (name + slug in the request locale and its fallbacks).
     *
     * Results are cached under `catalog:products:list:<hash>:<locale>` with a 60s TTL and a 24h
     * grace window. Search queries skip the cache (long-tail keys would explode the keyspace).
     */
    async index(ctx: HttpContext) {
        return listProducts(requestInput(ctx.request), ctx.i18n.locale);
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
     * `GET /api/v1/products/facets` — the facets of a listing in one cached query: the price span
     * (lowest / highest current price, ignoring the `min_price` / `max_price` filters themselves, so a
     * price slider keeps its full range) and the match count. Same filters as `GET /products`;
     * replaces the two `limit=1` price-sorted probes a listing used to make.
     */
    async facets(ctx: HttpContext) {
        const locale = ctx.i18n.locale;
        const listing = { ...readListingFilters(requestInput(ctx.request)), minPrice: null, maxPrice: null };
        const rawSearch = ctx.request.input("search");
        const search = rawSearch === undefined || rawSearch === null || rawSearch === "" ? null : String(rawSearch);

        const build = async () => {
            const query = Product.query().apply((scopes) => scopes.published());
            const applied = await applyListingFilters(query, listing, search, locale);
            if (applied === null) return { data: { total: 0, price: null } };
            const row = (await query
                .clearOrder()
                .count("* as total")
                .min(`${LISTED_PRICE_SQL} as min_price`)
                .max(`${LISTED_PRICE_SQL} as max_price`)
                .pojo<{ total: string | number; min_price: string | number | null; max_price: string | number | null }>()
                .first()) ?? { total: 0, min_price: null, max_price: null };
            const total = Number(row.total ?? 0);
            const price =
                total > 0 && row.min_price !== null && row.max_price !== null
                    ? { min: Number(row.min_price), max: Number(row.max_price) }
                    : null;
            return { data: { total, price } };
        };

        if (search !== null) {
            await ensureTenantTrx();
            return build();
        }

        return cache.getOrSet({
            key: CacheKeys.catalog.productFacets(currentTenantId(), listing, locale),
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
     * The slug → id lookup is cached too (tag `catalog:products`, which every product write busts),
     * so a warm read touches no database. The payload itself is keyed by `product_id` (via the
     * `catalog:product:<id>` tag, which lets a product write invalidate one product without touching
     * the rest of the catalog).
     */
    async show(ctx: HttpContext) {
        const slug = String(ctx.params.slug);
        const locale = ctx.i18n.locale;
        const tenantId = currentTenantId();

        /**
         * Slugs are per-locale, so a storefront switching language mid-page cannot know the other
         * locale's slug. A purely numeric ref that matches no slug is therefore read as the product
         * id — the storefront's language switch links `/products/{id}` and redirects to the
         * localized slug from the response.
         */
        const resolved = await cache.getOrSet({
            key: CacheKeys.catalog.productSlug(tenantId, slug, locale),
            ttl: "5m",
            tags: [CacheTags.catalogProducts(tenantId)],
            factory: async () => {
                const translation = await currentTrx()
                    .from("product_translations")
                    .where("locale", locale)
                    .where("slug", slug)
                    .select("product_id")
                    .first();
                if (translation) return Number(translation.product_id);
                return /^\d+$/.test(slug) ? Number(slug) : null;
            },
        });

        if (resolved === null) {
            return ctx.response.status(404).json({ error: "product_not_found" });
        }

        const productId = resolved;
        const cached = await cache.getOrSet({
            key: CacheKeys.catalog.productDetail(tenantId, productId, locale),
            ttl: "5m",
            tags: [
                CacheTags.catalogProducts(tenantId),
                CacheTags.catalogProduct(tenantId, productId),
                CacheTags.recsProduct(tenantId, productId),
                CacheTags.recsAll(tenantId),
            ],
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

                /** The detail's price flips at the next deal edge or sale-window edge (its own or a variation's). */
                const boundary = nextPriceBoundary([
                    nextDealBoundary(product.deals ?? []),
                    ...[product, ...(product.variations ?? [])].flatMap((row) => [row.saleStartsAt, row.saleEndsAt]),
                ]);
                if (boundary !== null) {
                    const untilFlip = Math.max(1000, boundary.toMillis() - DateTime.utc().toMillis());
                    if (untilFlip < DETAIL_TTL_MS) ctx.setOptions({ ttl: untilFlip });
                }

                /**
                 * The product page's recommendation lists (W1–W3) ride the detail: public, the same for
                 * every shopper, busted with it and by the nightly run's `recs:product:{id}` tag.
                 */
                await loadSampleFlags("product", [product]);
                const detail = await resource<Record<string, unknown>>(
                    ProductTransformer.transform(product, locale).useVariant("forDetail"),
                );
                detail.data.recs = await productRecLists(productId);
                return detail;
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

/** The earliest of `edges` still ahead of now, or `null`. */
function nextPriceBoundary(edges: ReadonlyArray<DateTime | null | undefined>): DateTime | null {
    const now = DateTime.utc().toMillis();
    let next: DateTime | null = null;
    for (const edge of edges) {
        if (!edge || edge.toMillis() <= now) continue;
        if (next === null || edge.toMillis() < next.toMillis()) next = edge;
    }
    return next;
}
