/**
 * Typed empty payloads for the build-time placeholder tenant (`__shell__`). Under Cache Components a
 * route param needs one build-time value; that render must never call the API, yet it must take the
 * same code paths as a real shop (an empty catalog, not a special branch), or a runtime-only error
 * slips past the build (docs/performance.md §8.2 point 7). Pure: tests check the shapes.
 */

const EMPTY_PAGE = { data: [], meta: { page: 1, limit: 20, total: 0, lastPage: 0 } };

/**
 * The fixture body for an API URL (`…/api/v1/...`), or `null` for "not found" (a detail read by slug
 * or id: the placeholder has no rows).
 */
export function shellFixture(url: URL): unknown {
    const path = url.pathname.replace(/^.*?\/api\/v1/, "").replace(/\/+$/, "");
    switch (path) {
        case "/products":
            return EMPTY_PAGE;
        case "/products/batch":
            return { data: url.searchParams.getAll("q").map(() => EMPTY_PAGE) };
        case "/products/facets":
            return { data: { total: 0, price: null } };
        case "/currency":
            return null;
        case "/storefront/deals":
            return { data: { source: "none", ends_at: null, total: 0, fallback_enabled: true, categories: [], products: [] } };
        case "/storefront/home-collections":
            return { data: { fallback_enabled: true, rails: [] } };
        case "/storefront/design":
            return null;
        case "/categories":
        case "/brands":
        case "/attributes":
        case "/storefront/placements":
        case "/storefront/regions":
            return { data: [] };
        default:
            return /\/(?:reviews|variations|cities)$/.test(path) ? { data: [] } : null;
    }
}
