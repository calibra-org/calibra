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
    /** A guest's recently viewed cards (browser list), without the product being viewed. */
    recentlyViewed: (excludeId: number | null, locale: string) => ["recently-viewed", locale, excludeId] as const,
    suggest: (q: string, locale: string) => ["suggest", locale, q.trim().toLowerCase()] as const,
    products: {
        all: ["products"] as const,
        list: (query: Readonly<Record<string, string>>, locale: string) => ["products", locale, canonicalQuery(query)] as const,
        total: (query: Readonly<Record<string, string>>, locale: string) =>
            ["products", locale, canonicalQuery(query), "total"] as const,
    },
} as const;

/**
 * A query-string object in a stable form (keys sorted, blanks and `page` dropped), so `?a=1&b=2`
 * and `?b=2&a=1` share one cache entry and paging never forks an infinite list.
 */
export function canonicalQuery(query: Readonly<Record<string, string>>): string {
    return Object.keys(query)
        .filter((key) => key !== "page" && query[key] !== undefined && query[key] !== "")
        .sort()
        .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(query[key]!)}`)
        .join("&");
}
