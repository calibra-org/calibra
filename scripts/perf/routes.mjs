import { shopPath } from "./lib.mjs";

/**
 * What each app is measured on, built from the fixtures `stack.mjs` read out of the database copy
 * (ids and slugs of the shop under test). Persian (default locale) only.
 *
 * - `dev`: 6 representative routes for cold / warm compile in `next dev`.
 * - `crawl`: 30 page visits for the dev server's memory after a session.
 * - `hmr`: the file, the anchor text and the page for the one-line HMR edit. The edit inserts a
 *   `data-perf-hmr` attribute after the anchor, so it shows up in the DOM without changing layout.
 * - `nav` (panels): 8 pages visited in a loop by client-side navigation.
 * - `lists` (panels): list pages timed from a hard load to the first data row.
 * - `rsc`: routes whose RSC payload is fetched and sized.
 * - `vitals` (web): the 6 storefront routes for Web Vitals.
 */
export function routesFor(app, fx) {
    if (app === "admin") return prefixAdmin(adminRoutes(fx));
    return otherRoutes(app, fx);
}

/**
 * The admin's shop pages live under `/<shop>` on the one admin host (`shopPath`), so every route of
 * the plan, the HMR page included, gains that prefix; the client-navigation and RSC checks then
 * compare against the paths the browser really requests.
 */
function prefixAdmin(plan) {
    const out = {};
    for (const [key, value] of Object.entries(plan)) {
        if (Array.isArray(value)) out[key] = value.map((route) => shopPath("admin", route));
        else if (key === "hmr") out[key] = { ...value, route: shopPath("admin", value.route) };
        else out[key] = value;
    }
    return out;
}

/** The admin's plan, written as shop-relative paths (`prefixAdmin` adds the shop). */
function adminRoutes(fx) {
    const dev = ["/dashboard", "/products", `/products/${fx.productId}`, "/orders", `/orders/${fx.orderId}`, "/analytics"];
    const crawl = [
        "/dashboard",
        "/products",
        `/products/${fx.productId}`,
        "/products/new",
        "/products/categories",
        "/products/brands",
        "/products/tags",
        "/products/attributes",
        `/products/attributes/${fx.attributeId}`,
        "/products/reviews",
        "/orders",
        `/orders/${fx.orderId}`,
        "/orders/new",
        "/customers",
        `/customers/${fx.customerId}`,
        "/coupons",
        `/coupons/${fx.couponId}`,
        "/marketing/collections",
        "/marketing/deals",
        "/media",
        "/pages",
        `/pages/${fx.pageId}`,
        "/returns",
        "/analytics",
        "/analytics/revenue",
        "/analytics/products",
        "/settings",
        "/payments",
        "/shipping",
        "/branding",
    ];
    return {
        dev,
        crawl,
        hmr: { file: "src/components/PageHeader.tsx", anchor: "<h1", route: "/products" },
        /** The sidebar's settings link opens `/settings/general` (`/settings` only redirects there). */
        nav: ["/dashboard", "/orders", "/products", "/customers", "/coupons", "/analytics", "/media", "/settings/general"],
        lists: ["/products", "/orders", "/customers", "/coupons", "/products/reviews", "/pages"],
        rsc: [
            "/dashboard",
            "/products",
            `/products/${fx.productId}`,
            "/orders",
            `/orders/${fx.orderId}`,
            "/customers",
            "/analytics",
            /** `/settings` itself is a routing-layer redirect (no body); measure the page it lands on. */
            "/settings/general",
        ],
    };
}

function otherRoutes(app, fx) {
    const enc = (s) => encodeURI(s);
    if (app === "platform") {
        const dev = ["/", "/tenants", `/tenants/${fx.tenantId}`, "/billing", "/plans", "/infrastructure"];
        const distinct = [
            "/",
            "/tenants",
            ...fx.tenantIds.map((id) => `/tenants/${id}`),
            "/tenants/new",
            "/billing",
            `/billing/invoices/${fx.invoiceId}`,
            "/plans",
            "/infrastructure",
            "/settings",
        ];
        /** The console has 12 distinct pages; the crawl cycles them to 30 visits. */
        const crawl = Array.from({ length: 30 }, (_, i) => distinct[i % distinct.length]);
        return {
            dev,
            crawl,
            hmr: { file: "src/components/PageHeader.tsx", anchor: "<h1", route: "/tenants" },
            nav: [
                "/",
                "/tenants",
                `/tenants/${fx.tenantId}`,
                "/billing",
                "/plans",
                "/infrastructure",
                "/settings",
                `/billing/invoices/${fx.invoiceId}`,
            ],
            lists: ["/tenants", "/billing", "/plans"],
            rsc: ["/", "/tenants", `/tenants/${fx.tenantId}`, "/billing", "/plans", "/infrastructure"],
        };
    }
    if (app === "web") {
        const product = enc(`/product/${fx.productSlugs[0]}`);
        const category = enc(`/category/${fx.categorySlugs[0]}`);
        const dev = ["/", "/products", category, product, "/deals", "/cart"];
        const crawl = [
            "/",
            "/products",
            "/deals",
            "/categories",
            "/brands",
            "/cart",
            enc("/search?q=گوشی"),
            ...fx.categorySlugs.slice(0, 9).map((s) => enc(`/category/${s}`)),
            ...fx.productSlugs.slice(0, 10).map((s) => enc(`/product/${s}`)),
            ...fx.collectionSlugs.slice(0, 3).map((s) => `/collections/${s}`),
            "/login",
        ].slice(0, 30);
        return {
            dev,
            crawl,
            hmr: { file: "src/templates/bazaar/shell/footer.tsx", anchor: "<footer", route: "/" },
            vitals: dev,
            rsc: dev,
        };
    }
    throw new Error(`unknown app ${app}`);
}
