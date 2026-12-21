import { createHash } from "node:crypto";

/**
 * Single source of truth for every Bentocache key and tag the API touches. Centralising the
 * shape lets a write path stay honest with its read path — when a new endpoint adds a tag, the
 * matching invalidation call has somewhere obvious to land, instead of an inline string template
 * in a controller that nobody can grep for at refactor time.
 *
 * Key shape: `<domain>:<resource>:<scope>:<hash-of-params>:<locale>`. Every key includes the
 * locale segment because Persian and English responses are different bytes and must not share
 * a slot. Filter params are run through {@link hashFilters} which **sorts and normalises** them
 * first — `?category=shoes&page=1` and `?page=1&category=shoes` collide on the same key.
 */

/**
 * Tenant cache-key namespace. Every per-tenant cache key + tag must be prefixed with this so two
 * tenants never share a cache slot (a stale read across tenants is a data leak, not just staleness).
 * `null`/`undefined` (a global or un-tenanted path) collapses to `"global"`. Phase 2 threads this
 * through every remaining per-tenant cache caller; Phase 1 wires it into `settings_service`.
 */
export function tenantSegment(tenantId: number | string | bigint | null | undefined): string {
    return tenantId === null || tenantId === undefined ? "global" : `t${String(tenantId)}`;
}

/**
 * A tenant id is required everywhere a per-tenant cache key/tag is built. It is **not** nullable:
 * every cached read/write in this codebase runs under `tenant_context_middleware` (request) or a
 * `runWithTenant` block (job/seeder), so `currentTenantId()` is always available at the call site.
 * Making it required turns a forgotten argument into a compile error instead of a silent
 * cross-tenant cache leak.
 */
type TenantId = number | string | bigint;

/** Tag constants. Use these — never inline string tags in controllers or write paths. */
export const CacheTags = {
    /** Tenant registry / host→tenant resolution map. Invalidated when a tenant or domain changes (Phase 5). */
    tenants: "tenant:registry",
    /**
     * One staff account's cross-shop view (`GET /staff/me`): control plane, un-namespaced like
     * {@link CacheTags.tenants}. Busted by membership writes, profile and contact changes.
     */
    staffAccount: (accountId: number | string | bigint): string => `account:${String(accountId)}`,
    catalogProducts: (tenantId: TenantId): string => `${tenantSegment(tenantId)}:catalog:products`,
    catalogProduct: (tenantId: TenantId, productId: number | string | bigint): string =>
        `${tenantSegment(tenantId)}:catalog:product:${String(productId)}`,
    catalogCategories: (tenantId: TenantId): string => `${tenantSegment(tenantId)}:catalog:categories`,
    /** A product's public review list (the storefront page cache keys on it; the API list is live). */
    catalogReviews: (tenantId: TenantId, productId: number | string | bigint): string =>
        `${tenantSegment(tenantId)}:catalog:reviews:${String(productId)}`,
    catalogTaxonomy: (tenantId: TenantId): string => `${tenantSegment(tenantId)}:catalog:taxonomy`,
    shippingZones: (tenantId: TenantId): string => `${tenantSegment(tenantId)}:shipping:zones`,
    settingsGroup: (group: string, tenantId?: number | string | bigint | null): string =>
        `${tenantSegment(tenantId)}:settings:${group}`,
    currency: (tenantId: TenantId): string => `${tenantSegment(tenantId)}:currency:config`,
    /**
     * Public storefront tenant profile + branding (`GET /api/v1/storefront/tenant`). Busted by both
     * `CacheTags.tenants` (profile: name / template_key / status / domain edits in Phase 5) and this
     * tag (branding edits — the Phase-5 admin branding editor must `deleteByTag` this on every save).
     */
    storefrontTenant: (tenantId: TenantId): string => `${tenantSegment(tenantId)}:storefront:tenant`,
    /**
     * The published Composer design (`GET /api/v1/storefront/design`). Busted by publish / restore and
     * by writes that change a referenced entity's public face (collections, categories).
     */
    storefrontDesign: (tenantId: TenantId): string => `${tenantSegment(tenantId)}:storefront:design`,
    /**
     * The content page index (`GET /storefront/pages/index`: live pages' slugs and old-slug
     * redirects). Busted only when a slug or a page's liveness changes.
     */
    storefrontPageIndex: (tenantId: TenantId): string => `${tenantSegment(tenantId)}:storefront:pages`,
    /** One live content page's payload (`GET /storefront/pages/{id}`): its body or its meta changed. */
    storefrontPage: (tenantId: TenantId, pageId: number | bigint): string =>
        `${tenantSegment(tenantId)}:storefront:page:${String(pageId)}`,
    /**
     * Every content page payload: the refs embedded in page bodies (taxonomy, collections, media,
     * linked pages) and the General settings address. Busted wherever `design` is busted for refs.
     */
    storefrontPageRefs: (tenantId: TenantId): string => `${tenantSegment(tenantId)}:storefront:pagerefs`,
    /** The sitemap data (`GET /storefront/pages/sitemap`): live, indexable pages and their lastmod. */
    storefrontSitemap: (tenantId: TenantId): string => `${tenantSegment(tenantId)}:storefront:sitemap`,
    /**
     * The blog post index (`GET /storefront/posts/index`: live posts' slugs, old-slug redirects, the
     * category and tag archives with their page counts). Busted when a slug, a post's liveness or
     * taxonomy membership changes.
     */
    storefrontPostIndex: (tenantId: TenantId): string => `${tenantSegment(tenantId)}:storefront:postindex`,
    /**
     * Every public post list and everything that counts or orders live posts: the blog index and
     * archive pages, the pinned list, the feed, the taxonomy counts and every post's prev / next /
     * related cards.
     */
    storefrontPosts: (tenantId: TenantId): string => `${tenantSegment(tenantId)}:storefront:posts`,
    /** One live post's payload (`GET /storefront/posts/{id}`): its body or its meta changed. */
    storefrontPost: (tenantId: TenantId, postId: number | bigint): string =>
        `${tenantSegment(tenantId)}:storefront:post:${String(postId)}`,
    /**
     * Every post payload and card that embeds resolved refs (media, collections, linked pages and
     * posts). Busted wherever `design` is busted for refs.
     */
    storefrontPostRefs: (tenantId: TenantId): string => `${tenantSegment(tenantId)}:storefront:postrefs`,
    /** The blog taxonomy: the category tree, one category, one tag (names, SEO, covers). */
    storefrontPostTaxonomy: (tenantId: TenantId): string => `${tenantSegment(tenantId)}:storefront:posttax`,
    adminReports: (tenantId: TenantId): string => `${tenantSegment(tenantId)}:admin:reports`,
    /**
     * Audience report reads (`/api/v1/admin/reports/audience*`). Busted by the `audience-rollup`
     * schedule for every shop whose `analytics_daily` rows it rewrote (see `#services/audience/rollup`).
     */
    adminAudience: (tenantId: TenantId): string => `${tenantSegment(tenantId)}:admin:audience`,
    /**
     * The Recommendations card (`/api/v1/admin/reports/recommendations`). Busted by the `recs-rollup`
     * schedule for every shop whose `rec_daily` order columns it rewrote; the 2-minute TTL is the backstop.
     */
    adminRecs: (tenantId: TenantId): string => `${tenantSegment(tenantId)}:admin:recs`,
    /**
     * One product's precomputed neighbour lists (`product_neighbors`, `#services/recs/neighbors`).
     * Busted by the nightly `recs-neighbors` run only for lists that changed on screen.
     */
    recsProduct: (tenantId: TenantId, productId: number | string | bigint): string =>
        `${tenantSegment(tenantId)}:recs:product:${String(productId)}`,
    /** Every neighbour list of the shop: the coarse bust when one night changed more than 200 lists. */
    recsAll: (tenantId: TenantId): string => `${tenantSegment(tenantId)}:recs:all`,
    adminCustomers: (tenantId: TenantId): string => `${tenantSegment(tenantId)}:admin:customers`,
    adminCustomer: (tenantId: TenantId, customerId: number | string | bigint): string =>
        `${tenantSegment(tenantId)}:admin:customer:${String(customerId)}`,
    regionalProvinces: (tenantId: TenantId): string => `${tenantSegment(tenantId)}:regional:provinces`,
    regionalProvince: (tenantId: TenantId, code: string): string => `${tenantSegment(tenantId)}:regional:province:${code}`,
    /** Collections (titles, rules, hand-picked items). Busted by every admin collection write. */
    merchandisingCollections: (tenantId: TenantId): string => `${tenantSegment(tenantId)}:merchandising:collections`,
    /** The storefront deals rail / page. Busted by every admin deal write (and with the product tags). */
    merchandisingDeals: (tenantId: TenantId): string => `${tenantSegment(tenantId)}:merchandising:deals`,
} as const;

/**
 * Stable hash of a filter object. Keys are sorted, values normalised (numbers coerced from
 * numeric strings, strings lowercased+trimmed, booleans coerced, nullish dropped) before
 * stringification, so the same filter shape always produces the same hash regardless of how
 * the caller assembled the inputs.
 *
 * Returns the first 12 hex chars of a sha1 — collisions are not a correctness risk (a collision
 * just means two distinct filter shapes share a cache slot, which surfaces as one of them
 * appearing stale until TTL expiry; never a data-leak). 12 chars over the space of expected
 * filter shapes (low thousands) is comfortably safe.
 */
export function hashFilters(filters: Record<string, unknown>): string {
    const normalised: Array<[string, unknown]> = [];
    for (const rawKey of Object.keys(filters).sort()) {
        const value = normaliseValue(filters[rawKey]);
        if (value === undefined) continue;
        normalised.push([rawKey, value]);
    }
    return createHash("sha1").update(JSON.stringify(normalised)).digest("hex").slice(0, 12);
}

/**
 * Drop a value into a deterministic bucket so two requests with marginally different inputs
 * still share a key. Used by shipping rate enumeration to collapse small cart-total variations.
 * Returns a string suffix safe to embed in a cache key (no colons).
 */
export function bucketMinor(amount: number, bucketSize: number): string {
    if (!Number.isFinite(amount) || amount <= 0) return "0";
    return String(Math.floor(amount / bucketSize) * bucketSize);
}

function normaliseValue(value: unknown): unknown {
    if (value === undefined || value === null || value === "") return undefined;
    if (typeof value === "string") {
        const trimmed = value.trim();
        if (trimmed === "") return undefined;
        if (/^-?\d+$/.test(trimmed)) return Number(trimmed);
        if (/^-?\d+\.\d+$/.test(trimmed)) return Number(trimmed);
        if (trimmed === "true" || trimmed === "false") return trimmed === "true";
        return trimmed.toLowerCase();
    }
    if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
    if (typeof value === "boolean") return value;
    if (Array.isArray(value)) {
        const items = value.map(normaliseValue).filter((v) => v !== undefined);
        if (items.length === 0) return undefined;
        items.sort();
        return items;
    }
    if (typeof value === "object") {
        const inner: Array<[string, unknown]> = [];
        for (const k of Object.keys(value as Record<string, unknown>).sort()) {
            const v = normaliseValue((value as Record<string, unknown>)[k]);
            if (v !== undefined) inner.push([k, v]);
        }
        return inner.length === 0 ? undefined : inner;
    }
    return undefined;
}

/** Typed key builders, grouped by domain. Use these from every caller. */
export const CacheKeys = {
    catalog: {
        productList: (tenantId: TenantId, filters: Record<string, unknown>, locale: string): string =>
            `${tenantSegment(tenantId)}:catalog:products:list:${hashFilters(filters)}:${locale}`,
        productDetail: (tenantId: TenantId, slugOrId: string | number | bigint, locale: string): string =>
            `${tenantSegment(tenantId)}:catalog:products:detail:${String(slugOrId)}:${locale}`,
        /** Localized slug → product id (`null` = unknown slug), so a warm detail read needs no database. */
        productSlug: (tenantId: TenantId, slug: string, locale: string): string =>
            `${tenantSegment(tenantId)}:catalog:products:slug:${createHash("sha1").update(slug).digest("hex").slice(0, 16)}:${locale}`,
        /** Price span (and later counts) of a filtered listing (`GET /products/facets`). */
        productFacets: (tenantId: TenantId, filters: Record<string, unknown>, locale: string): string =>
            `${tenantSegment(tenantId)}:catalog:products:facets:${hashFilters(filters)}:${locale}`,
        productVariations: (tenantId: TenantId, productId: number | string | bigint, locale: string): string =>
            `${tenantSegment(tenantId)}:catalog:products:variations:${String(productId)}:${locale}`,
        categoriesFlat: (tenantId: TenantId, parentId: string | null | undefined, locale: string): string =>
            `${tenantSegment(tenantId)}:catalog:categories:flat:${parentId === null ? "null" : (parentId ?? "any")}:${locale}`,
        categoriesTree: (tenantId: TenantId, locale: string): string =>
            `${tenantSegment(tenantId)}:catalog:categories:tree:${locale}`,
        categoryDetail: (tenantId: TenantId, slug: string, locale: string): string =>
            `${tenantSegment(tenantId)}:catalog:categories:detail:${slug}:${locale}`,
        tags: (tenantId: TenantId, locale: string): string => `${tenantSegment(tenantId)}:catalog:taxonomy:tags:${locale}`,
        brands: (tenantId: TenantId, locale: string): string => `${tenantSegment(tenantId)}:catalog:taxonomy:brands:${locale}`,
        attributes: (tenantId: TenantId, locale: string): string =>
            `${tenantSegment(tenantId)}:catalog:taxonomy:attributes:${locale}`,
        attributesWithTerms: (tenantId: TenantId, locale: string): string =>
            `${tenantSegment(tenantId)}:catalog:taxonomy:attributes_terms:${locale}`,
        attributeTerms: (tenantId: TenantId, attributeId: number | string | bigint, locale: string): string =>
            `${tenantSegment(tenantId)}:catalog:taxonomy:attribute_terms:${String(attributeId)}:${locale}`,
    },
    shipping: {
        rates: (
            tenantId: TenantId,
            params: {
                country: string;
                regionId: number | null;
                postcode: string | null;
                itemsTotalBucket: string;
            },
        ): string => {
            const country = params.country.toUpperCase();
            const region = params.regionId === null ? "-" : String(params.regionId);
            const postcode = params.postcode === null || params.postcode === "" ? "-" : params.postcode;
            return `${tenantSegment(tenantId)}:shipping:rates:${country}:${region}:${postcode}:${params.itemsTotalBucket}:v3`;
        },
    },
    settings: {
        group: (group: string, tenantId?: number | string | bigint | null): string =>
            `${tenantSegment(tenantId)}:settings:group:${group}`,
    },
    /** Host/slug → tenant resolution, used by tenant_context_middleware (short TTL, tag: CacheTags.tenants). */
    tenant: {
        byHost: (host: string): string => `tenant:host:${host.toLowerCase()}`,
        byRef: (ref: string | number | bigint): string => `tenant:ref:${String(ref).toLowerCase()}`,
    },
    staff: {
        /** `GET /staff/me` for one account (control plane, locale-independent). */
        me: (accountId: number | string | bigint): string => `account:${String(accountId)}:me`,
        /** `GET /staff/shops/summary` for one account (control plane, locale-independent). */
        shopsSummary: (accountId: number | string | bigint): string => `account:${String(accountId)}:shops-summary`,
    },
    currency: {
        config: (tenantId: TenantId, locale: string): string => `${tenantSegment(tenantId)}:currency:config:${locale}`,
    },
    storefront: {
        /** Tenant profile + branding. Locale-independent (palette/logo/name don't translate). */
        tenant: (tenantId: TenantId): string => `${tenantSegment(tenantId)}:storefront:tenant`,
        /** The published Composer design of a template with its references resolved, per locale. */
        design: (tenantId: TenantId, template: string, locale: string): string =>
            `${tenantSegment(tenantId)}:storefront:design:${template}:${locale}`,
        /** The content page index (live slugs + old-slug redirects), locale-free. */
        pageIndex: (tenantId: TenantId): string => `${tenantSegment(tenantId)}:storefront:pages:index`,
        /** One live content page's payload in `locale`. */
        page: (tenantId: TenantId, pageId: number, locale: string): string =>
            `${tenantSegment(tenantId)}:storefront:pages:page:${pageId}:${locale}`,
        /** The sitemap data, locale-free. */
        pageSitemap: (tenantId: TenantId): string => `${tenantSegment(tenantId)}:storefront:pages:sitemap`,
        /** The blog post index (slugs, redirects, archives with page counts), locale-free. */
        postIndex: (tenantId: TenantId): string => `${tenantSegment(tenantId)}:storefront:posts:index`,
        /** One page of a public post list; `query` is the parsed `{page, category, tag, pinned}`. */
        postList: (tenantId: TenantId, query: Record<string, unknown>, locale: string): string =>
            `${tenantSegment(tenantId)}:storefront:posts:list:${hashFilters(query)}:${locale}`,
        /** One live post's payload in `locale`. */
        post: (tenantId: TenantId, postId: number, locale: string): string =>
            `${tenantSegment(tenantId)}:storefront:posts:post:${postId}:${locale}`,
        /** The blog category tree in `locale`. */
        postTaxonomy: (tenantId: TenantId, locale: string): string =>
            `${tenantSegment(tenantId)}:storefront:posts:taxonomy:${locale}`,
        /** One blog category's archive header in `locale`. */
        postCategory: (tenantId: TenantId, categoryId: number, locale: string): string =>
            `${tenantSegment(tenantId)}:storefront:posts:category:${categoryId}:${locale}`,
        /** One blog tag's archive header in `locale`. */
        postTag: (tenantId: TenantId, tagId: number, locale: string): string =>
            `${tenantSegment(tenantId)}:storefront:posts:tag:${tagId}:${locale}`,
        /** The blog's sitemap entries, locale-free. */
        postSitemap: (tenantId: TenantId): string => `${tenantSegment(tenantId)}:storefront:posts:sitemap`,
        /** The RSS feed data (Persian only in v1). */
        postFeed: (tenantId: TenantId): string => `${tenantSegment(tenantId)}:storefront:posts:feed`,
    },
    admin: {
        /**
         * Analytics report cache key. `scope` is the report id (`performance`, `revenue-stats`,
         * `orders-table`, …); `params` is the full window/sort/page object hashed into one slot so
         * `?date_from=…&date_to=…` and any reordering collide. Locale-scoped because category /
         * coupon / tax names resolve per locale.
         */
        report: (tenantId: TenantId, scope: string, params: Record<string, unknown>, locale: string): string =>
            `${tenantSegment(tenantId)}:admin:reports:${scope}:${hashFilters(params)}:${locale}`,
        /**
         * Most-used ranking for the admin taxonomy pickers (categories / tags / brands sidebar
         * cards on `/products/{id}`). Hashes the full filter object so `?perPage=10&sort=-used_count`
         * and `?sort=-used_count&perPage=10` collide. Locale-scoped because the resolved name /
         * slug fields differ per locale.
         */
        taxonomyUsedCount: (
            tenantId: TenantId,
            resource: "categories" | "tags" | "brands",
            filters: Record<string, unknown>,
            locale: string,
        ): string => `${tenantSegment(tenantId)}:admin:taxonomy:used-count:${resource}:${hashFilters(filters)}:${locale}`,
        customerCounts: (tenantId: TenantId): string => `${tenantSegment(tenantId)}:admin:customers:counts`,
        customerInsights: (tenantId: TenantId): string => `${tenantSegment(tenantId)}:admin:insights:customers`,
        customerStats: (tenantId: TenantId, customerId: number | string | bigint): string =>
            `${tenantSegment(tenantId)}:admin:customers:stats:${String(customerId)}`,
        customerAggregate: (tenantId: TenantId, customerId: number | string | bigint): string =>
            `${tenantSegment(tenantId)}:admin:customers:aggregate:${String(customerId)}`,
        regionalProvinces: (tenantId: TenantId, filters: Record<string, unknown>, locale: string): string =>
            `${tenantSegment(tenantId)}:admin:insights:regional:provinces:${hashFilters(filters)}:${locale}`,
        regionalProvinceDetail: (tenantId: TenantId, code: string, filters: Record<string, unknown>, locale: string): string =>
            `${tenantSegment(tenantId)}:admin:insights:regional:province:${code}:${hashFilters(filters)}:${locale}`,
    },
    search: {
        /**
         * Generation (ms epoch) of the tenant's last complete search reindex; absent → the tenant's
         * Meilisearch indexes are not trusted yet and Postgres answers its searches. No TTL.
         */
        ready: (tenantId: TenantId): string => `${tenantSegment(tenantId)}:search:ready`,
    },
    recs: {
        /** The deals band's pool with honest discounts and scoring features (personal "Deals for you"). */
        dealPool: (tenantId: TenantId, params: Record<string, unknown>): string =>
            `${tenantSegment(tenantId)}:recs:deal-pool:${hashFilters(params)}`,
        /** The shop's category tree, listing sizes and product / view shares (the visitor profile's prior). */
        categoryFacts: (tenantId: TenantId): string => `${tenantSegment(tenantId)}:recs:category-facts`,
        /** The no-results page's "most searched" chips (an aggregate, 1 h). */
        popularSearchTerms: (tenantId: TenantId, limit: number): string =>
            `${tenantSegment(tenantId)}:recs:popular-search-terms:${limit}`,
        /** One category's price spread and median among its own listing's sellable products (W7). */
        priceBands: (tenantId: TenantId): string => `${tenantSegment(tenantId)}:recs:price-bands`,
    },
    merchandising: {
        /** The storefront deals block; `params` carries category, limit and the fallback flag. */
        deals: (tenantId: TenantId, params: Record<string, unknown>, locale: string): string =>
            `${tenantSegment(tenantId)}:merchandising:deals:${hashFilters(params)}:${locale}`,
        collection: (tenantId: TenantId, slug: string, locale: string): string =>
            `${tenantSegment(tenantId)}:merchandising:collection:${slug}:${locale}`,
        homeCollections: (tenantId: TenantId, params: Record<string, unknown>, locale: string): string =>
            `${tenantSegment(tenantId)}:merchandising:home-collections:${hashFilters(params)}:${locale}`,
    },
} as const;
