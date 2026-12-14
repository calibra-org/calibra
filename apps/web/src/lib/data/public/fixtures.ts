/**
 * Typed empty payloads for the build-time placeholder tenant (`__shell__`). Under Cache Components a
 * route param needs one build-time value; that render must never call the API, yet it must take the
 * same code paths as a real shop (an empty catalog, not a special branch), or a runtime-only error
 * slips past the build (docs/performance.md §8.2 point 7). Pure: tests check the shapes.
 */

const EMPTY_PAGE = { data: [], meta: { page: 1, limit: 20, total: 0, lastPage: 0 } };

/** The placeholder shop's profile: an active bazaar shop with a neutral palette and no media. */
const SHELL_TENANT_PROFILE = {
    slug: "__shell__",
    name: "Shop",
    template_key: "bazaar",
    status: "active",
    currency: "IRR",
    recs_active: false,
    branding: {
        name: "Shop",
        tagline: "",
        font: "vazirmatn",
        logoUrl: null,
        faviconUrl: null,
        palette: {
            background: "oklch(99% 0.005 230)",
            foreground: "oklch(20% 0.03 250)",
            muted: "oklch(96% 0.01 230)",
            mutedForeground: "oklch(50% 0.02 250)",
            border: "oklch(90% 0.012 230)",
            accent: "oklch(52% 0.19 264)",
            accentForeground: "oklch(99% 0 0)",
        },
    },
};

/** The placeholder shop's blog: no posts, no categories, an empty feed and sitemap. */
const SHELL_POST_LIST = { data: [], meta: { page: 1, per_page: 12, total: 0, last_page: 1 } };
const SHELL_POST_FEED = {
    data: { base_url: "https://shell.invalid", shop: { name: "Shop", description: null, logo_url: null }, items: [] },
};
const SHELL_POST_SITEMAP = { data: { base_url: "https://shell.invalid", entries: [] } };
/** The shop origin read (`shopOrigin()`) of a page the placeholder renders in full (the blog index). */
const SHELL_PAGE_SITEMAP = { data: { base_url: "https://shell.invalid", entries: [] } };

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
        case "/storefront/tenant":
            return { data: SHELL_TENANT_PROFILE };
        case "/storefront/deals":
            return { data: { source: "none", ends_at: null, total: 0, fallback_enabled: true, categories: [], products: [] } };
        case "/storefront/home-collections":
            return { data: { fallback_enabled: true, rails: [] } };
        case "/storefront/design":
            return null;
        case "/storefront/posts":
            return SHELL_POST_LIST;
        case "/storefront/posts/feed":
            return SHELL_POST_FEED;
        case "/storefront/posts/sitemap":
            return SHELL_POST_SITEMAP;
        case "/storefront/pages/sitemap":
            return SHELL_PAGE_SITEMAP;
        case "/categories":
        case "/brands":
        case "/attributes":
        case "/storefront/regions":
        case "/storefront/posts/categories":
            return { data: [] };
        default:
            return /\/(?:reviews|variations|cities)$/.test(path) ? { data: [] } : null;
    }
}
