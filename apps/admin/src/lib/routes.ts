import { defineListRoute, defineRoute } from "@raayti/shared/routes";

/**
 * The admin's route tables: every page under `src/app/[locale]`, declared once. `routes` holds the
 * shop pages (`src/app/[locale]/[shop]/…`), written **shop-relative**: the navigation wrappers in
 * `#/lib/i18n/navigation` put the current shop in front (`/orders` → `/aurora/orders`), so no call
 * site spells the shop. `accountRoutes` holds the pages outside any shop (sign-in, the shops picker,
 * the account), which the wrappers never prefix.
 *
 * Link by naming an entry, never by spelling a path (`raayti/no-raw-internal-path`):
 *
 * ```tsx
 * <Link href={routes.coupons.detail.generate({ id: coupon.id })} />
 * router.push(routes.orders.list.generate(undefined, { filter: [scopeFilter("customer_id", id)] }));
 * ```
 *
 * Paths are locale-less; the locale-aware `Link` / `router` / `redirect` from `#/lib/i18n/navigation`
 * add the `/en` prefix and the shop. List pages are `defineListRoute`s: their search is the TableView grammar the
 * list's `useTableView` reads back (filters, sort, the list's declared `extras`, `sheets`).
 * `routes.test.ts` fails when a page here has no `page.tsx`, or a `page.tsx` is missing here.
 */
export const routes = {
    /** The shop's root (`/<shop>`), which redirects to the dashboard. */
    home: defineRoute("/"),
    dashboard: defineRoute("/dashboard"),
    subscription: defineRoute("/subscription"),
    design: defineRoute("/design"),
    templates: defineRoute("/templates"),
    messages: defineRoute("/messages"),

    analytics: {
        overview: defineRoute("/analytics"),
        revenue: defineRoute("/analytics/revenue"),
        orders: defineRoute("/analytics/orders"),
        products: defineRoute("/analytics/products"),
        categories: defineRoute("/analytics/categories"),
        coupons: defineRoute("/analytics/coupons"),
        taxes: defineRoute("/analytics/taxes"),
        stock: defineRoute("/analytics/stock"),
        map: defineRoute("/analytics/map"),
        audience: defineRoute("/analytics/audience"),
        recommendations: defineRoute("/analytics/recommendations"),
    },

    orders: {
        list: defineListRoute("/orders"),
        create: defineRoute("/orders/new"),
        detail: defineRoute("/orders/:id"),
    },
    /** Sales invoices and proformas «فاکتورها» (`docs/invoices.md` §6). The shop's Raayti bills are `subscription`. */
    salesInvoices: {
        list: defineListRoute("/invoices"),
        /** «فاکتور جدید»: `?customer=<id>` prefills the buyer. */
        create: defineRoute("/invoices/new"),
        detail: defineRoute("/invoices/:id"),
    },
    returns: {
        list: defineListRoute("/returns"),
        detail: defineRoute("/returns/:id"),
    },
    customers: {
        list: defineListRoute("/customers"),
        detail: defineRoute("/customers/:id"),
    },

    products: {
        list: defineListRoute("/products"),
        create: defineRoute("/products/new"),
        detail: defineRoute("/products/:id"),
        reviews: defineListRoute("/products/reviews"),
        categories: defineRoute("/products/categories"),
        brands: defineRoute("/products/brands"),
        tags: defineRoute("/products/tags"),
        attributes: defineRoute("/products/attributes"),
        attribute: defineRoute("/products/attributes/:id"),
        import: defineRoute("/products/import"),
        importHistory: defineRoute("/products/import/history"),
        export: defineRoute("/products/export"),
        exportHistory: defineRoute("/products/export/history"),
    },

    media: {
        library: defineRoute("/media"),
        detail: defineRoute("/media/:id"),
    },

    coupons: {
        list: defineListRoute("/coupons"),
        create: defineRoute("/coupons/new"),
        detail: defineRoute("/coupons/:id"),
    },
    marketing: {
        deals: defineRoute("/marketing/deals"),
        collections: defineRoute("/marketing/collections"),
        collection: defineRoute("/marketing/collections/:id"),
    },
    notifications: defineListRoute("/notifications"),
    /** Raayti Support «پشتیبانی» (`docs/support.md` §2): the shop's tickets and one thread. */
    support: {
        list: defineListRoute("/support"),
        /** «تیکت جدید»: `?topic=&ref=&request=&from=` (`newTicketSearch` in `#/lib/support/entry`). */
        create: defineRoute("/support/new"),
        detail: defineRoute("/support/:id"),
    },
    pages: {
        list: defineListRoute("/pages"),
        create: defineRoute("/pages/new"),
        detail: defineRoute("/pages/:id"),
    },
    /** Blog posts «نوشته‌ها» (blog spec §5.1): the list, the editor and the taxonomy screens. */
    posts: {
        list: defineListRoute("/posts"),
        create: defineRoute("/posts/new"),
        detail: defineRoute("/posts/:id"),
        categories: defineRoute("/posts/categories"),
        /** The comments moderation queue «دیدگاه‌ها»; `filter[]=post_id:in:<id>` scopes it to one post. */
        comments: defineListRoute("/posts/comments"),
        tags: defineListRoute("/posts/tags"),
    },

    settings: {
        overview: defineRoute("/settings"),
        /** One settings group (`general`, `checkout`, `notifications`, …). */
        group: defineRoute("/settings/:group"),
        /** Sales-invoice defaults, the seller block, stamp and signature (`docs/invoices.md` §6.6). */
        salesInvoices: defineRoute("/settings/invoices"),
        /** Members, roles and invitations. */
        team: defineRoute("/settings/team"),
        /** The shop's addresses: its Raayti one and its own domains. */
        domains: defineRoute("/settings/domains"),
        /** What the shop uses of its plan's limits. Paying for the plan is `subscription`. */
        plan: defineRoute("/settings/plan"),
    },
    /** AI apps connected to the shop over MCP (`docs/mcp.md` §2.4). */
    ai: {
        /** Connected apps; `?tab=tokens` lists personal tokens. */
        connections: defineRoute("/ai"),
        activity: defineRoute("/ai/activity"),
        approvals: defineRoute("/ai/approvals"),
        /** One approval, by its `mpl_…` handle. */
        approval: defineRoute("/ai/approvals/:id"),
        policy: defineRoute("/ai/policy"),
    },
    payments: {
        list: defineRoute("/payments"),
        gateway: defineRoute("/payments/:code"),
    },
    shipping: {
        overview: defineRoute("/shipping"),
        zones: defineRoute("/shipping/zones"),
        methods: defineRoute("/shipping/methods"),
    },
    tax: {
        overview: defineRoute("/tax"),
        classes: defineRoute("/tax/classes"),
        rates: defineListRoute("/tax/rates"),
        options: defineRoute("/tax/options"),
    },
} as const;

/**
 * The pages outside any shop (`docs/multi-workspace.md` §2.1). Link to them with `AccountLink` /
 * `useAccountRouter()` (or any wrapper: their first segments are reserved, so they are never
 * prefixed with a shop).
 */
export const accountRoutes = {
    /** The resolver: the last-used shop, the only shop, the picker or create-shop. */
    root: defineRoute("/"),
    login: defineRoute("/login"),
    forgotPassword: defineRoute("/forgot-password"),
    resetPassword: defineRoute("/reset-password"),
    invite: defineRoute("/invite"),
    /** Where a new shop's owner lands while signed in as someone else: go on as the new account or stay. */
    signup: defineRoute("/signup"),
    shops: defineRoute("/shops"),
    shopsNew: defineRoute("/shops/new"),
    account: defineRoute("/account"),
    /** An AI app asks to connect (`?request=mar_…`, or `?error=…` from the authorize endpoint). */
    oauthConsent: defineRoute("/oauth/consent"),

    dev: {
        designSystem: defineRoute("/dev/ds"),
        tokens: defineRoute("/dev/ds/tokens"),
        primitive: defineRoute("/dev/ds/:primitive"),
    },
} as const;
