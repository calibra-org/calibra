import "server-only";
import type { StorefrontOperations, StorefrontSchemas } from "@calibra/sdk";
import { getLocale } from "next-intl/server";
import { cache } from "react";

import { apiEditor, apiServer } from "#/lib/api";
import { createBatchLoader } from "#/lib/batch-loader";
import { isNotFound, isUnauthorized } from "#/lib/errors";
import { fallbackMoneyConfig, type MoneyFormatConfig, toMoneyConfig } from "#/lib/format";
import { cartToken, editorToken, sessionToken } from "#/lib/session";

/**
 * The storefront's read layer. Every loader goes through {@link apiServer} (locale + tenant + session
 * forwarded) and is wrapped in React `cache()` so a page that renders the same data in several
 * components (layout header + page body) asks the API once per request. Writes live in
 * `src/actions/*`.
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
export type StorefrontPlacement = Schemas["StorefrontPlacement"];
export type StorefrontBanner = Schemas["StorefrontBanner"];
export type ProductListQuery = NonNullable<StorefrontOperations["catalogProductsIndex"]["parameters"]["query"]> & {
    attribute?: string;
    attribute_term?: string;
    featured?: boolean;
};

/**
 * The shop's display-currency formatter config for the active locale (the label is "Toman" in
 * English, "تومان" in Persian), falling back to Toman when the API is unreachable.
 */
export const getMoneyConfig = cache(async (): Promise<MoneyFormatConfig> => {
    const locale = await getLocale();
    try {
        const api = await apiServer();
        const { data } = await api.storefront.GET("/api/v1/currency");
        return data ? toMoneyConfig(data.data.display, locale) : fallbackMoneyConfig(locale);
    } catch {
        return fallbackMoneyConfig(locale);
    }
});

/** Every category (flat, `parent_id` links them), in the shop's menu order. */
export const getCategories = cache(async (): Promise<Category[]> => {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.GET("/api/v1/categories");
        return (data?.data ?? []).slice().sort((a, b) => a.menu_order - b.menu_order);
    } catch {
        return [];
    }
});

/** A category by its localized slug, or `null`. */
export const getCategory = cache(async (slug: string): Promise<Category | null> => {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.GET("/api/v1/categories/{slug}", { params: { path: { slug } } });
        return data?.data ?? null;
    } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
    }
});

export const getBrands = cache(async (): Promise<Brand[]> => {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.GET("/api/v1/brands");
        return data?.data ?? [];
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
        const api = await apiServer();
        const { data } = await api.storefront.GET("/api/v1/attributes", { params: { query: { include: "terms" } } });
        return (data?.data ?? []).map(({ terms, ...attribute }) => ({
            attribute,
            terms: (terms ?? []).slice().sort((a, b) => a.menu_order - b.menu_order),
        }));
    } catch {
        return [];
    }
});

export type ProductFacets = Schemas["ProductFacets"];

/** Request-memoized by the query's VALUE, like {@link listProducts}. */
const productFacetsByKey = cache(async (key: string): Promise<ProductFacets | null> => {
    const query = JSON.parse(key) as ProductListQuery;
    const api = await apiServer();
    const { data } = await api.storefront.GET("/api/v1/products/facets", { params: { query } });
    return data?.data ?? null;
});

/**
 * A listing's facets in one cached call: the match count and the price span (minor units) over the
 * query's filters (its `min_price` / `max_price`, page, limit and sort are ignored).
 */
export function getProductFacets(query: ProductListQuery): Promise<ProductFacets | null> {
    const rest: Record<string, unknown> = { ...query };
    for (const key of ["min_price", "max_price", "page", "limit", "sort", "fields"]) delete rest[key];
    const entries = Object.entries(rest)
        .filter(([, value]) => value !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return productFacetsByKey(JSON.stringify(Object.fromEntries(entries)));
}

/**
 * The shop's merchandising placements (home hero carousel, promo tiles, …) with the banners live
 * right now, in the merchant's order. An outage reads as "no banners", so the home falls back to
 * its generated hero instead of breaking.
 */
export const getPlacements = cache(async (): Promise<StorefrontPlacement[]> => {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.GET("/api/v1/storefront/placements");
        return data?.data ?? [];
    } catch {
        return [];
    }
});

/** One page of a product list: the cards and the pagination meta. */
export type ProductListPage = { data: Product[]; meta: PaginationMeta };

/** The API's cap on lists per `GET /products/batch`. */
const PRODUCT_LIST_BATCH_MAX = 16;

/** The `GET /products` query string of a canonical list key (the batch endpoint's `q`). */
function listQueryString(key: string): string {
    /** Every listing renders cards: the slim projection skips sku, dimensions, descriptions and the gallery. */
    const params = new URLSearchParams({ fields: "card" });
    for (const [name, value] of Object.entries(JSON.parse(key) as Record<string, unknown>)) {
        if (value === undefined || value === null) continue;
        params.set(name, String(value));
    }
    return params.toString();
}

function emptyPage(key: string): ProductListPage {
    return { data: [], meta: { page: 1, limit: (JSON.parse(key) as ProductListQuery).limit ?? 20, total: 0, lastPage: 0 } };
}

/**
 * The lists of one window, in one API round trip: a single list goes to `GET /products`, two or more
 * to `GET /products/batch` (same parameters, same API cache entries).
 */
async function fetchProductLists(keys: string[]): Promise<ProductListPage[]> {
    const api = await apiServer();
    if (keys.length === 1) {
        const query = JSON.parse(keys[0]!) as ProductListQuery;
        const { data } = await api.storefront.GET("/api/v1/products", { params: { query: { fields: "card", ...query } } });
        return [data ?? emptyPage(keys[0]!)];
    }
    const { data } = await api.storefront.GET("/api/v1/products/batch", {
        params: { query: { q: keys.map(listQueryString) } },
    });
    if (!data) throw new Error("product list batch failed");
    return data.data;
}

/**
 * The request's product-list batcher: every list asked for before the next macrotask (the home's
 * rails, a landing's tiles, a listing's page and price probes) goes out together. Search lists go
 * alone (the batch endpoint ignores `search`).
 */
const productListLoader = cache(() =>
    createBatchLoader<string, ProductListPage>(fetchProductLists, {
        maxBatchSize: PRODUCT_LIST_BATCH_MAX,
        solo: (key) => "search" in (JSON.parse(key) as ProductListQuery),
    }),
);

/**
 * One page of the catalog. Identical queries in one render share a single request, however each
 * caller spelled the object (key order and `undefined` fields don't matter), and every list asked
 * for in the same moment rides one batched round trip.
 */
export function listProducts(query: ProductListQuery): Promise<ProductListPage> {
    const entries = Object.entries(query)
        .filter(([, value]) => value !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return productListLoader().load(JSON.stringify(Object.fromEntries(entries)));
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
    try {
        const api = await apiServer();
        const { data } = await api.storefront.GET("/api/v1/products/{slug}", { params: { path: { slug } } });
        return data?.data ?? null;
    } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
    }
});

/** Variation rows with their `image_media_id` (the detail payload omits it). */
export const getVariationImages = cache(async (productId: number): Promise<Record<number, number | null>> => {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.GET("/api/v1/products/{id}/variations", { params: { path: { id: productId } } });
        return Object.fromEntries((data?.data ?? []).map((row) => [row.id, row.image_media_id ?? null]));
    } catch {
        return {};
    }
});

/** Approved reviews of a product, newest first. */
export const getReviews = cache(async (productId: number): Promise<Review[]> => {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.GET("/api/v1/products/{id}/reviews", { params: { path: { id: productId } } });
        return data?.data ?? [];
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
        const api = await apiServer();
        const { data } = await api.storefront.GET("/api/v1/storefront/regions", { params: { query: { country: "IR" } } });
        return data?.data ?? [];
    } catch {
        return [];
    }
});

/** The cities of a province (Persian names; the dataset has no English ones), sorted by name. */
export const getCities = cache(async (regionId: number): Promise<Region[]> => {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.GET("/api/v1/storefront/regions/{id}/cities", {
            params: { path: { id: regionId } },
        });
        return data?.data ?? [];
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
        const api = await apiServer();
        const { data } = await api.storefront.GET("/api/v1/storefront/deals", {
            params: { query: { limit, ...(category ? { category } : {}) } },
        });
        if (data) return data.data;
    } catch {
        /** An outage hides the deals block instead of breaking the page. */
    }
    return { source: "none", ends_at: null, total: 0, fallback_enabled: true, categories: [], products: [] };
});

/** A public collection's header by slug, or `null` when it is missing or private. */
export const getCollection = cache(async (slug: string): Promise<StorefrontCollection | null> => {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.GET("/api/v1/collections/{slug}", { params: { path: { slug } } });
        return data?.data ?? null;
    } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
    }
});

/** The collections shown as home rails; an outage keeps the home's automatic rails. */
export const getHomeCollections = cache(async (): Promise<HomeCollections> => {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.GET("/api/v1/storefront/home-collections", { params: { query: { limit: 12 } } });
        if (data) return data.data;
    } catch {
        /** Fall through to "no curated rails, keep the automatic picks". */
    }
    return { fallback_enabled: true, rails: [] };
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
        const api = await apiServer();
        const { data } = await api.storefront.GET("/api/v1/storefront/design", { params: { query: { template } } });
        return data?.data ?? null;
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
