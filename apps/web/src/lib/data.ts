import "server-only";
import type { StorefrontSchemas } from "@raayti/sdk";
import { isLocale, type Locale } from "@raayti/shared/i18n";
import { getLocale } from "next-intl/server";
import { locale as rootLocale, tenant as rootTenant } from "next/root-params";
import { connection } from "next/server";
import { cache } from "react";

import { apiEditor, apiServer, hostTenantRef } from "#/lib/api";
import { type PostProducts, postProductNeeds } from "#/lib/content/post-body";
import {
    productFacets,
    productFacetsLive,
    type ProductListPage,
    type ProductListQuery,
    productListLive,
    productListPage,
    sharedListAllowed,
    popularSearchTerms,
} from "#/lib/data/public/catalog";
import { publicApi, type TenantKey, tenantKeyOf } from "#/lib/data/public/client";
import { canonicalKey } from "#/lib/data/public/keys";
import { publishedPage, shopOrigin, type StorefrontPage as StorefrontPagePayload } from "#/lib/data/public/pages";
import {
    postCategory,
    postList,
    type PostListQuery,
    postTag,
    postTaxonomy,
    publishedPost,
    type StorefrontPost,
    type StorefrontPostCategory,
    type StorefrontPostCard,
    type StorefrontPostCategoryNode,
    type StorefrontPostList,
    type StorefrontPostTag,
} from "#/lib/data/public/posts";
import { productBySlug, productReviews, variationImages } from "#/lib/data/public/product";
import {
    cities as cachedCities,
    collectionBySlug,
    currencyDisplay,
    deals as cachedDeals,
    homeCollections,
    publishedDesign,
    regions as cachedRegions,
    shopProfile,
    type StorefrontTenant,
} from "#/lib/data/public/shop";
import {
    attributesWithTerms,
    brands as cachedBrands,
    categories as cachedCategories,
    categoryBySlug,
} from "#/lib/data/public/taxonomy";
import { isNotFound, isUnauthorized } from "#/lib/errors";
import { fallbackMoneyConfig, type MoneyFormatConfig, toMoneyConfig } from "#/lib/format";
import { orderByIds } from "#/lib/recs/lists";
import { cartToken, editorToken, sessionToken } from "#/lib/session";
import { currentTenant } from "#/lib/tenant/current-tenant";
import { tenantSlugForRef } from "#/lib/tenant/tenant-by-ref";

/**
 * The storefront's read layer, in two halves:
 *
 * - **Public reads** (catalog, taxonomy, deals, collections, design, currency, regions) are served
 *   by the cached, cookie-free loaders in `lib/data/public/*` (`'use cache: remote'`, tagged per
 *   shop, busted by the API's revalidation webhook). The functions below bind them to this request's
 *   shop and locale ({@link publicScope}) and keep the old failure behaviour: a cached loader throws
 *   on an outage (an error is never cached), and the wrapper turns that into the empty fallback the
 *   page expects. The cached-shell phase calls the explicit `(tenant, locale, …)` loaders directly.
 * - **Personal reads** (cart, account, favourites, alerts, recently viewed, the editor) go through
 *   {@link apiServer} (locale + tenant + session forwarded) and are never shared.
 *
 * Every function is wrapped in React `cache()` so a page that renders the same data in several
 * components asks once per request. Writes live in `src/actions/*`.
 */

type Schemas = StorefrontSchemas["schemas"];
export type Product = Schemas["Product"];
export type ProductDetail = Schemas["ProductDetail"];
export type Category = Schemas["Category"];
export type Brand = Schemas["Brand"];
export type Attribute = Schemas["Attribute"];
export type AttributeTerm = Schemas["AttributeTerm"];
export type Review = Schemas["Review"];
export type Cart = Schemas["Cart"];
export type CartLine = Schemas["CartLine"];
export type Order = Schemas["Order"];
export type OrderDetail = Schemas["OrderDetail"];
export type OrderHistoryEntry = Schemas["OrderHistoryEntry"];
export type OrderNoteEntry = Schemas["OrderNoteEntry"];
export type CustomerAddress = Schemas["CustomerAddress"];
export type CustomerDownload = Schemas["CustomerDownload"];
export type PaymentMethod = Schemas["PaymentMethod"];
export type Region = Schemas["Region"];
export type DeliverySlotCalendar = Schemas["DeliverySlotCalendar"];
export type ShippingEstimate = Schemas["ShippingEstimate"];
export type AuthUser = Schemas["AuthUser"];
export type CustomerProfile = Schemas["CustomerProfile"];
export type PaginationMeta = Schemas["PaginationMeta"];
export type CartSavedItem = Schemas["CartSavedItem"];
export type Wishlist = Schemas["Wishlist"];
export type WishlistItem = Schemas["WishlistItem"];
export type RecentlyViewedProduct = Schemas["RecentlyViewedProduct"];
export type ProductAlert = Schemas["ProductAlert"];
export type PublicSalesInvoice = Schemas["PublicSalesInvoice"];
export type { ProductListPage, ProductListQuery };

/**
 * The shop and locale of a per-tenant route tree (bazaar: `app/bazaar/[tenant]/[locale]`), read from
 * the root params. Reading them is not a request API, so a cached page shell can call every public
 * loader below. `null` in the default tree (no `[tenant]` param) and where root params are not
 * available (route handlers, server actions).
 */
async function routeScope(): Promise<{ tenant: TenantKey; locale: Locale } | null> {
    try {
        const [slug, active] = (await Promise.all([rootTenant(), rootLocale()])) as [unknown, unknown];
        if (typeof slug !== "string" || typeof active !== "string" || !isLocale(active)) return null;
        return { tenant: tenantKeyOf(slug), locale: active };
    } catch {
        return null;
    }
}

/**
 * This request's shop and locale: the explicit arguments of every cached public loader. A bazaar
 * render reads its route params; a default-template render reads the shop the proxy validated
 * (`x-raayti-tenant-data`); a route handler or editor route (outside the proxy) resolves it from the
 * Host. `null` when the request names no active shop.
 */
const publicScope = cache(async (): Promise<{ tenant: TenantKey; locale: Locale } | null> => {
    const routed = await routeScope();
    if (routed) return routed;
    const [tenant, active] = await Promise.all([currentTenant(), getLocale()]);
    const slug = tenant?.slug ?? (await tenantSlugForRef(await hostTenantRef()));
    if (!slug) return null;
    return { tenant: tenantKeyOf(slug), locale: isLocale(active) ? active : "fa" };
});

/** {@link publicScope}, or a throw for a request with no shop (callers' fallbacks catch it). */
async function requireScope(): Promise<{ tenant: TenantKey; locale: Locale }> {
    const scope = await publicScope();
    if (!scope) throw new Error("no shop on this request");
    return scope;
}

/**
 * The shop's display-currency formatter config for the active locale (the label is "Toman" in
 * English, "تومان" in Persian), falling back to Toman when the API is unreachable.
 */
export const getMoneyConfig = cache(async (): Promise<MoneyFormatConfig> => {
    const scope = await publicScope();
    const locale = scope?.locale ?? (await getLocale());
    try {
        if (!scope) throw new Error("no shop on this request");
        const display = await currencyDisplay(scope.tenant, scope.locale);
        return display ? toMoneyConfig(display, locale) : fallbackMoneyConfig(locale);
    } catch {
        return fallbackMoneyConfig(locale);
    }
});

/**
 * The shop's public profile and branding for this request: the cached copy in a bazaar render (no
 * request API), the proxy's header copy elsewhere. Throws when there is no shop (a bug upstream: the
 * proxy never routes a request without one).
 */
export const getShopProfile = cache(async (): Promise<StorefrontTenant> => {
    const routed = await routeScope();
    if (routed) {
        return shopProfile(routed.tenant, routed.locale);
    }
    const tenant = await currentTenant();
    if (!tenant) throw new Error("getShopProfile(): no tenant on the request");
    return tenant;
});

/** Every category (flat, `parent_id` links them), in the shop's menu order. */
export const getCategories = cache(async (): Promise<Category[]> => {
    try {
        const { tenant, locale } = await requireScope();
        return await cachedCategories(tenant, locale);
    } catch {
        return [];
    }
});

/** A category by its localized slug, or `null`. */
export const getCategory = cache(async (slug: string): Promise<Category | null> => {
    const { tenant, locale } = await requireScope();
    return categoryBySlug(tenant, locale, slug);
});

/** The shop's most searched terms (the no-results page's chips, W14); `[]` on any failure. */
export const getPopularSearchTerms = cache(async (): Promise<string[]> => {
    try {
        const { tenant, locale } = await requireScope();
        return await popularSearchTerms(tenant, locale, 8);
    } catch {
        return [];
    }
});

export const getBrands = cache(async (): Promise<Brand[]> => {
    try {
        const { tenant, locale } = await requireScope();
        return await cachedBrands(tenant, locale);
    } catch {
        return [];
    }
});

/**
 * Attributes with their terms — the attribute facets of the catalog filter and the PDP picker
 * labels. One call (`include=terms`), not one per attribute.
 */
export const getAttributesWithTerms = cache(async (): Promise<{ attribute: Attribute; terms: AttributeTerm[] }[]> => {
    try {
        const { tenant, locale } = await requireScope();
        return await attributesWithTerms(tenant, locale);
    } catch {
        return [];
    }
});

export type ProductFacets = Schemas["ProductFacets"];

/** Request-memoized by the query's VALUE, like {@link listProducts}. */
const productFacetsByKey = cache(async (key: string): Promise<ProductFacets | null> => {
    const { tenant, locale } = await requireScope();
    const shared = await sharedListAllowed(tenant, locale, JSON.parse(key) as ProductListQuery);
    return shared ? productFacets(tenant, locale, key) : productFacetsLive(tenant, locale, key);
});

/**
 * A listing's facets in one cached call: the match count and the price span (minor units) over the
 * query's filters (its `min_price` / `max_price`, page, limit and sort are ignored).
 */
export function getProductFacets(query: ProductListQuery): Promise<ProductFacets | null> {
    const rest: Record<string, unknown> = { ...query };
    for (const key of ["min_price", "max_price", "page", "limit", "sort", "fields"]) delete rest[key];
    return productFacetsByKey(canonicalKey(rest as Parameters<typeof canonicalKey>[0]));
}

/** Request-memoized by the canonical query key. */
const listProductsByKey = cache(async (key: string): Promise<ProductListPage> => {
    const { tenant, locale } = await requireScope();
    const query = JSON.parse(key) as ProductListQuery;
    return (await sharedListAllowed(tenant, locale, query))
        ? productListPage(tenant, locale, key)
        : productListLive(tenant, locale, query);
});

/**
 * One page of the catalog. Identical queries in one render share one read, however each caller
 * spelled the object (key order and `undefined` fields don't matter). Cacheable lists come from the
 * shared cache (and their misses ride one batched API round trip per moment); search, price ranges,
 * deep pages and filter values the shop does not have go to the API live.
 */
export function listProducts(query: ProductListQuery): Promise<ProductListPage> {
    return listProductsByKey(canonicalKey(query as Parameters<typeof canonicalKey>[0]));
}

/** A product rail (home / related). Failures render an empty rail instead of breaking the page. */
export async function productRail(query: ProductListQuery): Promise<Product[]> {
    try {
        return (await listProducts(query)).data;
    } catch {
        return [];
    }
}

/** A product by its localized slug, or `null` when it does not exist in this locale. */
export const getProduct = cache(async (slug: string): Promise<ProductDetail | null> => {
    const { tenant, locale } = await requireScope();
    return productBySlug(tenant, locale, slug);
});

/** Variation rows with their `image_media_id` (the detail payload omits it). */
export const getVariationImages = cache(async (productId: number): Promise<Record<number, number | null>> => {
    try {
        const { tenant, locale } = await requireScope();
        return await variationImages(tenant, locale, productId);
    } catch {
        return {};
    }
});

/**
 * Approved reviews of a product, newest first. A signed-in shopper's list carries their own votes
 * (`my_vote`), so it is read live with their session; guests share the cached list.
 */
export const getReviews = cache(async (productId: number): Promise<Review[]> => {
    try {
        if (await sessionToken()) {
            const api = await apiServer();
            const { data } = await api.storefront.GET("/api/v1/products/{id}/reviews", { params: { path: { id: productId } } });
            return data?.data ?? [];
        }
        return await getPublicReviews(productId);
    } catch {
        return [];
    }
});

/**
 * Approved reviews of a product as every guest sees them (cached per shop, no `my_vote`). A cached
 * page renders these; the shopper's own votes come from the page's viewer hole.
 */
export const getPublicReviews = cache(async (productId: number): Promise<Review[]> => {
    try {
        const { tenant, locale } = await requireScope();
        return await productReviews(tenant, locale, productId);
    } catch {
        return [];
    }
});

/**
 * The shopper's cart, or `null` when there is none yet. A render never creates a cart: without a
 * cart cookie or a session there is nothing to fetch, and asking would mint an orphan cart row per
 * page view. The first add-to-cart (a server action) creates it.
 */
export const getCart = cache(async (): Promise<Cart | null> => {
    try {
        return await loadCart();
    } catch {
        return null;
    }
});

/**
 * Like {@link getCart}, but a failure to reach the API throws instead of reading as "empty" — for
 * the cart and checkout pages, where showing "your cart is empty" during an outage would be a lie
 * (their error boundaries offer a retry instead).
 */
export const loadCart = cache(async (): Promise<Cart | null> => {
    const [cart, session] = await Promise.all([cartToken(), sessionToken()]);
    if (!cart && !session) return null;
    const api = await apiServer();
    const { data } = await api.storefront.GET("/api/v1/cart");
    return data?.data ?? null;
});

/** The signed-in shopper (user + customer profile), or `null` when signed out or the session expired. */
export const getMe = cache(async (): Promise<{ user: AuthUser; customer: CustomerProfile | null } | null> => {
    if (!(await sessionToken())) return null;
    try {
        const api = await apiServer();
        const { data } = await api.storefront.GET("/api/v1/account/me");
        return data ? { user: data.user, customer: data.customer } : null;
    } catch (error) {
        if (isUnauthorized(error) || isNotFound(error)) return null;
        return null;
    }
});

export const getRegions = cache(async (): Promise<Region[]> => {
    try {
        const { tenant, locale } = await requireScope();
        return await cachedRegions(tenant, locale);
    } catch {
        return [];
    }
});

/** The cities of a province (Persian names; the dataset has no English ones), sorted by name. */
export const getCities = cache(async (regionId: number): Promise<Region[]> => {
    try {
        const { tenant, locale } = await requireScope();
        return await cachedCities(tenant, locale, regionId);
    } catch {
        return [];
    }
});

/**
 * What shipping to a province costs for an order of `amount` (minor units) and the earliest
 * delivery slot, or `null` when the API is unreachable (the product page then just omits the line).
 */
export const getShippingEstimate = cache(async (regionId: number, amount: number): Promise<ShippingEstimate | null> => {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.GET("/api/v1/storefront/shipping-estimate", {
            params: { query: { region_id: regionId, amount: Math.max(0, Math.round(amount)) } },
        });
        return data?.data ?? null;
    } catch {
        return null;
    }
});

export const getPaymentMethods = cache(async (): Promise<PaymentMethod[]> => {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.GET("/api/v1/storefront/payment-methods");
        return data?.data ?? [];
    } catch {
        return [];
    }
});

/**
 * The shop's checkout rules: whether a guest buyer verifies their mobile at checkout and gets an
 * account with the purchase. An unreachable API reads as "off" — the guest checkout that needs no
 * extra step (the API refuses the step anyway when the shop switched it off).
 */
export const getCheckoutSettings = cache(async (): Promise<{ guestAutoAccount: boolean }> => {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.GET("/api/v1/storefront/checkout-settings");
        return { guestAutoAccount: data?.data.guest_auto_account ?? false };
    } catch {
        return { guestAutoAccount: false };
    }
});

export async function getOrders(page: number): Promise<{ data: Order[]; meta: PaginationMeta }> {
    const api = await apiServer();
    const { data } = await api.storefront.GET("/api/v1/account/orders", {
        params: { query: { page, limit: 10, "sort[]": ["id:desc"] } },
    });
    return data ?? { data: [], meta: { page, limit: 10, total: 0, lastPage: 0 } };
}

/** Find one of the shopper's orders by its human order number (the gateway return carries only that). */
export async function findOrderByNumber(orderNumber: number): Promise<Order | null> {
    const api = await apiServer();
    const { data } = await api.storefront.GET("/api/v1/account/orders", {
        params: { query: { "filter[]": [`order_number:eq:${orderNumber}`], limit: 1 } },
    });
    return data?.data[0] ?? null;
}

export const getOrder = cache(async (id: number): Promise<OrderDetail | null> => {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.GET("/api/v1/account/orders/{id}", { params: { path: { id } } });
        return data?.data ?? null;
    } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
    }
});

export async function getOrderHistory(id: number): Promise<OrderHistoryEntry[]> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.GET("/api/v1/account/orders/{id}/history", {
            params: { path: { id }, query: { limit: 100, "sort[]": ["occurred_at:asc"] } },
        });
        return data?.data ?? [];
    } catch {
        return [];
    }
}

export async function getOrderNotes(id: number): Promise<OrderNoteEntry[]> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.GET("/api/v1/account/orders/{id}/notes", {
            params: { path: { id }, query: { limit: 100 } },
        });
        return data?.data ?? [];
    } catch {
        return [];
    }
}

/** The signed-in shopper's address book (default first, then most recently used). */
export const getAddresses = cache(async (): Promise<CustomerAddress[]> => {
    const api = await apiServer();
    const { data } = await api.storefront.GET("/api/v1/account/addresses", { params: { query: { limit: 50 } } });
    return data?.data ?? [];
});

export async function getDownloads(): Promise<CustomerDownload[]> {
    const api = await apiServer();
    const { data } = await api.storefront.GET("/api/v1/account/downloads", { params: { query: { limit: 50 } } });
    return data?.data ?? [];
}

/**
 * Product ids on the signed-in shopper's default list (what fills the hearts), or `null` when signed
 * out. A failure reads as "nothing hearted" rather than breaking the page.
 */
export const getFavoriteIds = cache(async (): Promise<number[] | null> => {
    if (!(await sessionToken())) return null;
    try {
        const api = await apiServer();
        const { data } = await api.storefront.GET("/api/v1/account/favorites");
        return data?.data.product_ids ?? [];
    } catch (error) {
        if (isUnauthorized(error)) return null;
        return [];
    }
});

/** The shopper's lists (default first). */
export async function getWishlists(): Promise<Wishlist[]> {
    const api = await apiServer();
    const { data } = await api.storefront.GET("/api/v1/account/wishlists");
    return data?.data ?? [];
}

/** One page of a list's products with live cards, or `null` when the list is not the shopper's. */
export async function getWishlistItems(id: number, page: number): Promise<{ data: WishlistItem[]; meta: PaginationMeta } | null> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.GET("/api/v1/account/wishlists/{id}/items", {
            params: { path: { id }, query: { page, limit: 24 } },
        });
        return data ?? null;
    } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
    }
}

/**
 * The signed-in shopper's recently viewed products (newest first), or `[]` for guests — their list
 * lives in the browser and is loaded client-side.
 */
export const getRecentlyViewed = cache(async (limit: number = 12): Promise<RecentlyViewedProduct[]> => {
    if (!(await sessionToken())) return [];
    try {
        const api = await apiServer();
        const { data } = await api.storefront.GET("/api/v1/account/recently-viewed", { params: { query: { limit } } });
        return data?.data ?? [];
    } catch {
        return [];
    }
});

/** One page of the shopper's product alerts. */
export async function getProductAlerts(page: number): Promise<{ data: ProductAlert[]; meta: PaginationMeta }> {
    const api = await apiServer();
    const { data } = await api.storefront.GET("/api/v1/account/product-alerts", {
        params: { query: { page, limit: 20 } },
    });
    return data ?? { data: [], meta: { page, limit: 20, total: 0, lastPage: 0 } };
}

export type StorefrontDeals = Schemas["StorefrontDeals"];
export type StorefrontCollection = Schemas["StorefrontCollection"];
export type HomeCollections = Schemas["HomeCollections"];

/**
 * The deals block (home rail, `/deals` header + category tabs): curated live deals, else the
 * automatic on-sale fallback, else `source: "none"`. A failure reads as "nothing to show".
 */
export const getDeals = cache(async (category: number | null = null, limit = 20): Promise<StorefrontDeals> => {
    try {
        const { tenant, locale } = await requireScope();
        return await cachedDeals(tenant, locale, category, limit);
    } catch {
        /** An outage hides the deals block instead of breaking the page. */
        return { source: "none", ends_at: null, total: 0, fallback_enabled: true, categories: [], products: [] };
    }
});

/** A public collection's header by slug, or `null` when it is missing or private. */
export const getCollection = cache(async (slug: string): Promise<StorefrontCollection | null> => {
    const { tenant, locale } = await requireScope();
    return collectionBySlug(tenant, locale, slug);
});

/** The collections shown as home rails; an outage keeps the home's automatic rails. */
export const getHomeCollections = cache(async (): Promise<HomeCollections> => {
    try {
        const { tenant, locale } = await requireScope();
        return await homeCollections(tenant, locale, 12);
    } catch {
        /** Fall through to "no curated rails, keep the automatic picks". */
        return { fallback_enabled: true, rails: [] };
    }
});

/** The signed-in shopper's active alerts on one product (to show "we'll let you know"). */
export async function getActiveAlertsFor(productId: number): Promise<ProductAlert[]> {
    if (!(await sessionToken())) return [];
    try {
        const api = await apiServer();
        const { data } = await api.storefront.GET("/api/v1/account/product-alerts", {
            params: { query: { limit: 20, "filter[]": [`product_id:eq:${productId}`, "status:eq:active"] } },
        });
        return data?.data ?? [];
    } catch {
        return [];
    }
}

export type PublishedDesign = Schemas["PublishedDesign"];
export type ComposerDraft = Schemas["ComposerDraft"];
export type ComposerSession = Schemas["ComposerSession"];
export type DesignVersionDetail = Schemas["DesignVersionDetail"];

/**
 * The shop's PUBLISHED Composer design for a template (`GET /storefront/design`, cached by the API),
 * or `null` when nothing was published (render the template's default composition) or the API is
 * unreachable — a shop page never breaks over its design.
 */
export const getPublishedDesign = cache(async (template: string): Promise<PublishedDesign | null> => {
    try {
        const { tenant, locale } = await requireScope();
        return await publishedDesign(tenant, locale, template);
    } catch {
        return null;
    }
});

/**
 * The editor session behind this browser's editor cookie, validated by the API (session, tenant,
 * permission), or `null`. Never cached beyond the request.
 */
export const getEditorSession = cache(async (): Promise<ComposerSession | null> => {
    const token = await editorToken();
    if (!token) return null;
    try {
        const api = await apiEditor(token);
        const { data } = await api.storefront.GET("/api/v1/composer/session");
        return data?.data ?? null;
    } catch {
        return null;
    }
});

/** One published version with its resolved references (the editor's read-only preview; editor session only). */
export const getDesignVersion = cache(async (id: number): Promise<DesignVersionDetail | null> => {
    const token = await editorToken();
    if (!token) return null;
    try {
        const api = await apiEditor(token);
        const { data } = await api.storefront.GET("/api/v1/composer/versions/{id}", { params: { path: { id } } });
        return data?.data ?? null;
    } catch {
        return null;
    }
});

/** The private DRAFT design (editor session only; `no-store`, never in a shared cache). */
export const getDraftDesign = cache(async (): Promise<ComposerDraft | null> => {
    const token = await editorToken();
    if (!token) return null;
    try {
        const api = await apiEditor(token);
        const { data } = await api.storefront.GET("/api/v1/composer/design");
        return data?.data ?? null;
    } catch {
        return null;
    }
});

export type ComposerPageDraft = Schemas["ComposerPageDraft"];
export type ComposerPageVersionDetail = Schemas["ComposerPageVersionDetail"];

/** A content page's private DRAFT (editor session only; `no-store`, never in a shared cache). */
export const getPageDraft = cache(async (id: number): Promise<ComposerPageDraft | null> => {
    const token = await editorToken();
    if (!token) return null;
    try {
        const api = await apiEditor(token);
        const { data } = await api.storefront.GET("/api/v1/composer/pages/{id}/design", { params: { path: { id } } });
        return data?.data ?? null;
    } catch {
        return null;
    }
});

/** One published version of a content page (the editor's read-only preview; editor session only). */
export const getPageVersion = cache(async (id: number, versionId: number): Promise<ComposerPageVersionDetail | null> => {
    const token = await editorToken();
    if (!token) return null;
    try {
        const api = await apiEditor(token);
        const { data } = await api.storefront.GET("/api/v1/composer/pages/{id}/versions/{versionId}", {
            params: { path: { id, versionId } },
        });
        return data?.data ?? null;
    } catch {
        return null;
    }
});

/**
 * A LIVE content page (published body + meta) bound to this request's shop and locale, or `null`
 * (not live: a race with a hide or a trash; the proxy only rewrites ids from the live index). An
 * outage throws (the route's error boundary offers a retry; an error is never cached).
 */
export const getPublishedPage = cache(async (id: number): Promise<StorefrontPagePayload | null> => {
    const { tenant, locale } = await requireScope();
    return publishedPage(tenant, locale, id);
});

/**
 * A sales invoice by the token of its payable link, or `null` when the link is unknown, replaced or
 * malformed (one 404 for all, so a guess learns nothing). Read at request time and never cached: it is
 * personal, addressed by a secret, and its state changes under the customer. Forwards the shopper's IP,
 * which the API's guess limit counts. An outage or a spent limit throws (the route's error boundary).
 */
export const getSalesInvoice = cache(async (token: string | null): Promise<PublicSalesInvoice | null> => {
    if (!token) return null;
    try {
        const api = await apiServer({ client: "ip" });
        const { data } = await api.storefront.GET("/api/v1/storefront/sales-invoices/{token}", { params: { path: { token } } });
        return data?.data ?? null;
    } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
    }
});

/** The shop's primary origin for absolute canonical URLs, or `null` when unreadable (canonicals are then left out). */
export const getShopOrigin = cache(async (): Promise<string | null> => {
    try {
        const { tenant, locale } = await requireScope();
        return await shopOrigin(tenant, locale);
    } catch {
        return null;
    }
});

export type {
    PostListQuery,
    StorefrontPost,
    StorefrontPostCard,
    StorefrontPostCategory,
    StorefrontPostCategoryNode,
    StorefrontPostList,
    StorefrontPostTag,
};

/**
 * One list page of the blog (the index, an archive, the pinned posts), or `null` when the API has no
 * such page (a race with the index the proxy checked). An outage throws (never cached).
 */
export const getPostList = cache(
    async (
        page: number,
        filter: { category?: number; tag?: number; pinned?: boolean } = {},
    ): Promise<StorefrontPostList | null> => {
        const { tenant, locale } = await requireScope();
        return postList(tenant, locale, { page, ...filter });
    },
);

/** A LIVE post (published body + meta), or `null` (not live: a race with a hide or a trash). An outage throws. */
export const getPublishedPost = cache(async (id: number): Promise<StorefrontPost | null> => {
    const { tenant, locale } = await requireScope();
    return publishedPost(tenant, locale, id);
});

/** The blog's category tree with live post counts; `[]` on an outage (the chips hide). */
export const getPostTaxonomy = cache(async (): Promise<StorefrontPostCategoryNode[]> => {
    try {
        const { tenant, locale } = await requireScope();
        return await postTaxonomy(tenant, locale);
    } catch {
        return [];
    }
});

/** One category's archive header, or `null`. An outage throws. */
export const getPostCategory = cache(async (id: number): Promise<StorefrontPostCategory | null> => {
    const { tenant, locale } = await requireScope();
    return postCategory(tenant, locale, id);
});

/** One tag's archive header, or `null`. An outage throws. */
export const getPostTag = cache(async (id: number): Promise<StorefrontPostTag | null> => {
    const { tenant, locale } = await requireScope();
    return postTag(tenant, locale, id);
});

/**
 * A post's DRAFT for the preview route (`GET /storefront/posts/preview?token=`), never cached: the
 * token was minted by the admin for this post, so the answer must be that post. `null` for a
 * missing, expired or foreign token, or a token for another post than the URL names.
 */
export async function getPostPreview(id: number, token: string | null): Promise<StorefrontPost | null> {
    if (!token || token.length > 512) return null;
    /**
     * A per-request, uncached read: say so before the SDK call, or Cache Components meets
     * openapi-fetch's `Math.random()` request id while prerendering and fails the route.
     */
    await connection();
    const { tenant, locale } = await requireScope();
    try {
        const { data } = await publicApi(tenant, locale).storefront.GET("/api/v1/storefront/posts/preview", {
            params: { query: { token } },
            cache: "no-store",
        });
        return data?.data && data.data.id === id ? data.data : null;
    } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
    }
}

/** Products by id in the given order, from the cached catalog (`GET /products?include=…`); unpublished ones are left out. */
export async function getPostsProducts(ids: readonly number[]): Promise<Product[]> {
    if (ids.length === 0) return [];
    return orderByIds(await productRail({ include: ids.join(","), limit: ids.length }), ids);
}

/**
 * Everything a post body's product blocks show, read when the page renders (product data is never
 * stored in a post, blog spec D10): the cards' and hand-picked grids' products in one catalog read,
 * and each collection grid's products through the collection rail loader. A failure shows nothing
 * (`productRail` answers `[]`), never a broken page.
 */
export async function getPostProducts(
    doc: StorefrontPost["document"],
    refs: StorefrontPost["refs"],
): Promise<PostProducts<Product>> {
    const needs = postProductNeeds(doc as unknown as Parameters<typeof postProductNeeds>[0]);
    const [products, collections] = await Promise.all([
        getPostsProducts(needs.productIds),
        Promise.all(
            needs.collections.map(async ({ id, limit }) => {
                const slug = refs.collections[String(id)]?.slug;
                return [id, slug ? await productRail({ collection: slug, limit }) : []] as const;
            }),
        ),
    ]);
    return {
        byId: Object.fromEntries(products.map((product) => [product.id, product])),
        byCollection: Object.fromEntries(collections),
    };
}
