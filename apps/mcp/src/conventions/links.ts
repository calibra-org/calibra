/**
 * Dashboard deep links (`docs/mcp.md` §6.8): `admin_url = ${MCP_ADMIN_ORIGIN}/${slug}${path}`, with
 * the shop-relative paths of `apps/admin/src/lib/routes.ts` (Persian default, no locale prefix).
 * `links.test.ts` parses that file's `defineRoute` literals so a renamed page fails here first.
 */
export const ADMIN_PATHS = {
    dashboard: "/dashboard",
    analytics: "/analytics",
    analyticsRevenue: "/analytics/revenue",
    analyticsOrders: "/analytics/orders",
    analyticsProducts: "/analytics/products",
    analyticsCategories: "/analytics/categories",
    analyticsCoupons: "/analytics/coupons",
    analyticsTaxes: "/analytics/taxes",
    analyticsStock: "/analytics/stock",
    analyticsMap: "/analytics/map",
    analyticsAudience: "/analytics/audience",
    orders: "/orders",
    order: "/orders/:id",
    salesInvoices: "/invoices",
    salesInvoice: "/invoices/:id",
    returns: "/returns",
    return: "/returns/:id",
    customers: "/customers",
    customer: "/customers/:id",
    products: "/products",
    product: "/products/:id",
    reviews: "/products/reviews",
    categories: "/products/categories",
    brands: "/products/brands",
    tags: "/products/tags",
    attributes: "/products/attributes",
    attribute: "/products/attributes/:id",
    productExports: "/products/export/history",
    media: "/media",
    mediaItem: "/media/:id",
    coupons: "/coupons",
    coupon: "/coupons/:id",
    deals: "/marketing/deals",
    collections: "/marketing/collections",
    collection: "/marketing/collections/:id",
    pages: "/pages",
    page: "/pages/:id",
    posts: "/posts",
    post: "/posts/:id",
    postCategories: "/posts/categories",
    postTags: "/posts/tags",
    design: "/design",
    settings: "/settings",
    settingsGroup: "/settings/:group",
    shipping: "/shipping",
    taxRates: "/tax/rates",
} as const;

/**
 * Pages the dashboard adds in a later package (WP-4 / WP-9). The
 * drift test allows these to be missing from `routes.ts` until they land.
 */
export const PENDING_ADMIN_PATHS = {
    ai: "/ai",
    aiApprovals: "/ai/approvals",
    aiApproval: "/ai/approvals/:id",
} as const;

export type AdminPage = keyof typeof ADMIN_PATHS | keyof typeof PENDING_ADMIN_PATHS;

const ALL_PATHS: Readonly<Record<AdminPage, string>> = { ...ADMIN_PATHS, ...PENDING_ADMIN_PATHS };

/** The shop-relative path of `page` with `:params` filled (each value URI-encoded). */
export function adminPath(page: AdminPage, params: Readonly<Record<string, string | number>> = {}): string {
    return ALL_PATHS[page].replace(/:(\w+)/g, (whole, key: string) => {
        const value = params[key];
        return value === undefined ? whole : encodeURIComponent(String(value));
    });
}

/** The absolute dashboard URL of `path` in shop `slug`. */
export function adminUrl(adminOrigin: string, slug: string, path: string): string {
    const relative = path.startsWith("/") ? path : `/${path}`;
    return `${adminOrigin}/${encodeURIComponent(slug)}${relative === "/" ? "" : relative}`;
}
