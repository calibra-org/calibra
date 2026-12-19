/**
 * The storefront's TanStack Query key factory — the one place a query key is spelled. Keys are
 * tuples rooted at a domain so `invalidateQueries({ queryKey: keys.products.all })` hits every
 * listing at once. Locale is part of every catalog key: the same query in another language is a
 * different result (names, slugs).
 */
export const keys = {
    cart: () => ["cart"] as const,
    favorites: () => ["favorites"] as const,
    session: () => ["session"] as const,
    /** The product page's viewer (signed in, alerts on it), seeded by the page's viewer hole. */
    pdpViewer: (productId: number) => ["pdp-viewer", productId] as const,
    /** The signed-in shopper's server-side history (`GET /api/recently-viewed`). */
    accountRecentlyViewed: (locale: string) => ["recently-viewed", "account", locale] as const,
    suggest: (q: string, locale: string) => ["suggest", locale, q.trim().toLowerCase()] as const,
    recentlyViewed: (ids: readonly number[], locale: string) => ["recently-viewed", locale, ids.join(",")] as const,
    provinces: (locale: string) => ["provinces", locale] as const,
    /** A post's comments («دیدگاه‌ها»): one infinite list per sort, viewer (votes, own pending) and locale. */
    postComments: {
        all: (postId: number) => ["post-comments", postId] as const,
        list: (postId: number, sort: string, viewer: string, locale: string) =>
            ["post-comments", postId, sort, viewer, locale] as const,
    },
    products: {
        all: ["products"] as const,
        list: (query: Readonly<Record<string, string>>, locale: string) => ["products", locale, canonicalQuery(query)] as const,
        /**
         * An infinite listing: also keyed by the page it STARTS from, because each start page is a
         * different list (`/products?page=2` continues from 2; `/products` from 1) — sharing one
         * entry would show whichever loaded first under the other's URL.
         */
        infinite: (query: Readonly<Record<string, string>>, locale: string, fromPage: number) =>
            ["products", locale, canonicalQuery(query), "from", fromPage] as const,
        total: (query: Readonly<Record<string, string>>, locale: string) =>
            ["products", locale, canonicalQuery(query), "total"] as const,
    },
} as const;

/**
 * A query-string object in a stable form (keys sorted, blanks and `page` dropped), so `?a=1&b=2`
 * and `?b=2&a=1` share one cache entry. The infinite key adds its start page back explicitly.
 */
export function canonicalQuery(query: Readonly<Record<string, string>>): string {
    return Object.keys(query)
        .filter((key) => key !== "page" && query[key] !== undefined && query[key] !== "")
        .sort()
        .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(query[key]!)}`)
        .join("&");
}
