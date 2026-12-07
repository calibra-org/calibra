import type { Capability } from "#authz/capabilities";
import type { AiBudgetMetric } from "#services/ai/policy_defaults";

/**
 * The MCP route policy (`docs/mcp.md` §4.9.4): an **allowlist** of admin route names a grant request
 * may reach, with the access each needs, its plan tier, its param allowlist and how it handles
 * customer identity. A route that is not a key here answers 403 `E_MCP_ROUTE_FORBIDDEN` to a grant,
 * so a new admin route is unreachable over MCP until someone adds it.
 *
 * The member gate enforces the never-list ({@link MCP_NEVER}) and `mcp: "refuse"` on every gate of a
 * route's chain; `enforceMcpPolicy` enforces the rest once per request. `route_roles.spec.ts` checks
 * this table against the router.
 *
 * Every admin route is also classified once (allowlisted here, {@link MCP_ROUTES_PLANNED},
 * {@link MCP_ROUTES_DASHBOARD_ONLY}, or refused by its own gates), and this table is checked against
 * `apps/mcp/tools.manifest.json`: `tests/functional/authz/mcp_coverage.spec.ts`.
 */

/** What a route needs from the grant: the policy decides, not the HTTP method. */
export type McpAccess = "read" | "write";

/**
 * How a route treats customer identity (mandatory for every entry):
 * - `count`: identity rows are counted against `customer_rows_per_day` and logged; `rows` says where
 *   they are in the body (`one` = the whole `data` object is one row) and `idField` names the id.
 * - `mask`: the listed fields (dotted paths inside each row) are removed from the response.
 * - `export`: an approved customer-export page (`docs/mcp.md` §5.5): the rows are counted and logged
 *   on the request transaction like `count`, but against the export plan's own cap rather than
 *   `customer_rows_per_day`, which the approval already lifted.
 * - `none`: the response carries no identity; `reason` says why.
 */
export type McpPii =
    | { mode: "count"; rows: "data" | "data.items" | "data.rows" | "one"; idField: string }
    | { mode: "export"; rows: "data.rows"; idField: string }
    | { mode: "mask"; fields: readonly string[] }
    | { mode: "none"; reason: string };

export interface McpRoutePolicy {
    access: McpAccess;
    /** Always needs a claimed plan operation. */
    tier?: 2;
    /** Needs a plan operation when the body has more items than this. */
    planAbove?: number;
    /** Route-param allowlist, e.g. `{ group: MCP_SETTINGS_GROUPS.allowed }`. */
    params?: Readonly<Record<string, readonly string[]>>;
    pii: McpPii;
    /**
     * Columns a grant may not filter on (`filter[]` / `filterOr[]`): identity the grant never sees,
     * which whether rows come back (or a count) would otherwise rebuild one character at a time.
     */
    unfilterable?: readonly string[];
    /** Budgets the route's controller enforces (documentation and a test hook). */
    budgets?: readonly AiBudgetMetric[];
    /** The per-grant report limiter. */
    limiter?: "mcp_reports";
}

/** Capabilities no grant ever exercises, whatever the access or role (§1.4). */
export const MCP_NEVER: readonly Capability[] = [
    "owners.manage",
    "ownership.transfer",
    "shop.close",
    "team.manage",
    "payments.manage",
    "billing.view",
    "billing.manage",
    "domains.manage",
    "customers.impersonate",
    "ai.connect",
    "ai.manage",
    "ai.policy",
];

/** Settings registry groups by MCP reachability; every registry group is in exactly one list. */
export const MCP_SETTINGS_GROUPS = {
    allowed: ["products", "notifications", "returns", "checkout", "merchandising", "recommendations"],
    refused: ["tax"],
} as const;

const NO_IDENTITY_AGGREGATE: McpPii = { mode: "none", reason: "aggregates only; no customer rows" };
/** Order list columns that hold the buyer's contact details. */
const ORDER_IDENTITY_FILTERS = ["billing_email"] as const;
const REPORT: McpRoutePolicy = { access: "read", pii: NO_IDENTITY_AGGREGATE, limiter: "mcp_reports" };

/**
 * The allowlist, keyed by route name (`router.toJSON()`). WP-1 holds the entries the wave-1 tools
 * need (`shop_overview`, `search`, `send_feedback`, `products_search`, `orders_search`, `report_run`);
 * WP-7 completes it from the tool catalog (§5.11).
 */
export const MCP_ROUTE_POLICY: Readonly<Record<string, McpRoutePolicy>> = {
    /** core: shop_overview, send_feedback */
    "admin.mcp.context": { access: "read", pii: { mode: "none", reason: "the caller's own membership and shop" } },
    "admin.mcp.feedback.store": { access: "read", pii: { mode: "none", reason: "stores feedback; answers no shop data" } },
    "admin.reports.dashboard": REPORT,

    /**
     * plans (§4.6): read routes, as they change no shop data themselves; a write kind needs a
     * read-write grant, which the plans service checks per kind.
     */
    "admin.mcp.plans.store": {
        access: "read",
        pii: { mode: "none", reason: "a plan holds counts and diffs, never customer rows" },
    },
    "admin.mcp.plans.show": {
        access: "read",
        pii: { mode: "none", reason: "a plan holds counts and diffs, never customer rows" },
    },
    "admin.mcp.plans.claim": { access: "read", pii: { mode: "none", reason: "plan status only" } },
    "admin.mcp.plans.complete": { access: "read", pii: { mode: "none", reason: "plan status only" } },
    "admin.mcp.plans.export_next": { access: "read", pii: { mode: "export", rows: "data.rows", idField: "id" } },

    /** core: jobs_get (status only, never a download token) */
    "admin.mcp.jobs.product_exports.show": { access: "read", pii: { mode: "none", reason: "export status and counts only" } },

    /** content: draft_get / draft_update (never publish), media_import_url */
    "admin.mcp.drafts.design.show": { access: "read", pii: { mode: "none", reason: "the storefront design draft" } },
    "admin.mcp.drafts.design.update": { access: "write", pii: { mode: "none", reason: "the storefront design draft" } },
    "admin.mcp.drafts.pages.show": { access: "read", pii: { mode: "none", reason: "a content page draft" } },
    "admin.mcp.drafts.pages.update": { access: "write", pii: { mode: "none", reason: "a content page draft" } },
    "admin.media.import": { access: "write", pii: { mode: "none", reason: "stores an image; answers the media row" } },

    "admin.orders.counts": {
        access: "read",
        pii: { mode: "none", reason: "counts by status only" },
        unfilterable: ORDER_IDENTITY_FILTERS,
    },

    /** core: search */
    "admin.links.search": { access: "read", pii: { mode: "none", reason: "catalog and content link targets only" } },
    "admin.customers.index": { access: "read", pii: { mode: "count", rows: "data", idField: "id" } },
    "admin.coupons.index": { access: "read", pii: { mode: "mask", fields: ["email_restrictions"] } },

    /** catalog: products_search */
    "admin.products.index": { access: "read", pii: { mode: "none", reason: "catalog rows only" } },
    "admin.products.picker": { access: "read", pii: { mode: "none", reason: "catalog rows only" } },

    /** orders: orders_search */
    "admin.orders.index": {
        access: "read",
        pii: {
            mode: "mask",
            fields: ["billing_phone", "billing_email", "customer.email", "customer.phone"],
        },
        unfilterable: ORDER_IDENTITY_FILTERS,
    },

    /** analytics: report_run */
    "admin.reports.sales_stats": REPORT,
    "admin.reports.revenue": REPORT,
    "admin.reports.orders": { ...REPORT, pii: { mode: "mask", fields: ["customer"] } },
    "admin.reports.products": REPORT,
    "admin.reports.categories": REPORT,
    "admin.reports.coupons": REPORT,
    "admin.reports.taxes": REPORT,
    "admin.reports.stock": REPORT,
    "admin.reports.top_products": REPORT,
    "admin.reports.top_categories": REPORT,
    "admin.reports.audience": REPORT,
    "admin.reports.audience.sources": REPORT,
    "admin.reports.audience.pages": REPORT,
    "admin.insights.customers": REPORT,
    "admin.insights.regional.provinces": REPORT,
};

/** Whether `capability` is on the never-list. */
export function isMcpNever(capability: Capability | undefined): boolean {
    return capability !== undefined && MCP_NEVER.includes(capability);
}

/**
 * Merges `route → value` groups into one map, refusing a route listed twice (a duplicate key in an
 * object literal would silently keep the last value and hide a misclassification).
 */
function routeMap<V>(groups: ReadonlyArray<readonly [V, readonly string[]]>): Readonly<Record<string, V>> {
    const map: Record<string, V> = {};
    for (const [value, routes] of groups) {
        for (const route of routes) {
            if (Object.hasOwn(map, route)) throw new Error(`mcp_policy: route "${route}" is listed twice`);
            map[route] = value;
        }
    }
    return map;
}

/**
 * Routes a v1 catalog tool (`docs/mcp.md` §5.2–§5.9) will call whose tool does not exist yet, keyed
 * by route name with the tool's name. A planned route may already be in {@link MCP_ROUTE_POLICY} (WP-7
 * adds the entries before the tools land). Once the tool ships (it appears in
 * `apps/mcp/tools.manifest.json`), its entries here are stale and `mcp_coverage.spec.ts` fails until
 * they are removed. Each route names the first tool that calls it.
 *
 * `customers_export_preview` calls `admin.mcp.plans.store`, planned under `products_bulk_preview`.
 */
export const MCP_ROUTES_PLANNED: Readonly<Record<string, string>> = routeMap([
    /** core: plans */
    ["products_bulk_preview", ["admin.mcp.plans.store"]],
    ["jobs_get", ["admin.mcp.plans.show", "admin.mcp.jobs.product_exports.show"]],
    ["plan_apply", ["admin.mcp.plans.claim", "admin.mcp.plans.complete"]],
    ["customers_export_fetch", ["admin.mcp.plans.export_next"]],

    /** catalog */
    ["product_get", ["admin.products.show", "admin.variations.index", "admin.products.performance"]],
    ["product_create", ["admin.products.store"]],
    ["product_update", ["admin.products.patch"]],
    ["products_bulk_preview", ["admin.products.batch"]],
    ["product_trash", ["admin.products.destroy", "admin.products.restore"]],
    ["variations_upsert", ["admin.variations.batch"]],
    ["inventory_adjust", ["admin.products.inventory", "admin.products.inventory.update"]],
    [
        "taxonomy_list",
        [
            "admin.categories.index",
            "admin.tags.index",
            "admin.brands.index",
            "admin.attributes.index",
            "admin.terms.index",
            "admin.shippingClasses.index",
        ],
    ],
    [
        "taxonomy_upsert",
        [
            "admin.categories.store",
            "admin.categories.patch",
            "admin.tags.store",
            "admin.tags.patch",
            "admin.brands.store",
            "admin.brands.patch",
            "admin.attributes.store",
            "admin.attributes.patch",
            "admin.terms.store",
            "admin.terms.patch",
            "admin.shippingClasses.store",
            "admin.shippingClasses.patch",
        ],
    ],
    ["products_export_start", ["admin.exports.start"]],
    ["reviews_list", ["admin.reviews.index", "admin.reviews.counts"]],
    ["review_moderate", ["admin.reviews.update", "admin.reviews.reply.store", "admin.reviews.reply.update"]],

    /** orders */
    [
        "order_get",
        [
            "admin.orders.show",
            "admin.orders.notes.index",
            "admin.orders.history.index",
            "admin.orders.refunds.index",
            "admin.orders.customerStats",
            "admin.payment_attempts.index",
        ],
    ],
    ["order_update_status", ["admin.orders.status", "admin.orders.markShipped", "admin.shippingCarriers.index"]],
    ["order_update_address", ["admin.orders.address.update"]],
    ["order_add_note", ["admin.orders.notes.store"]],
    ["returns_search", ["admin.returns.index", "admin.returns.counts", "admin.returns.show"]],
    ["return_update", ["admin.returns.approve", "admin.returns.reject", "admin.returns.receive"]],

    /** customers */
    [
        "customer_get",
        [
            "admin.customers.show",
            "admin.customers.stats",
            "admin.customers.timeline",
            "admin.customers.notes.index",
            "admin.customers.marketing.show",
        ],
    ],
    ["customer_create", ["admin.customers.store", "admin.customers.tags.attach", "admin.customers.notes.store"]],
    [
        "customer_update",
        ["admin.customers.update", "admin.customers.tags.detach", "admin.customer-tags.store", "admin.customers.status.update"],
    ],

    /** marketing */
    ["coupons_search", ["admin.coupons.codeCheck", "admin.coupons.redemptions"]],
    ["coupon_upsert", ["admin.coupons.store", "admin.coupons.patch", "admin.coupons.test"]],
    [
        "merchandising_list",
        ["admin.deals.index", "admin.collections.index", "admin.banners.index", "admin.bannerPlacements.index"],
    ],
    [
        "merchandising_upsert",
        [
            "admin.deals.store",
            "admin.deals.update",
            "admin.collections.store",
            "admin.collections.update",
            "admin.collections.preview",
        ],
    ],
    [
        "reorder",
        [
            "admin.categories.reorder",
            "admin.terms.reorder",
            "admin.deals.reorder",
            "admin.collections.reorder",
            "admin.taxRates.reorder",
            "admin.shippingZoneMethods.reorder",
        ],
    ],

    /** content */
    ["pages_list", ["admin.pages.index", "admin.pages.counts"]],
    ["page_create", ["admin.pages.presets", "admin.pages.slugCheck", "admin.pages.store"]],
    ["draft_get", ["admin.mcp.drafts.design.show", "admin.mcp.drafts.pages.show"]],
    ["draft_update", ["admin.mcp.drafts.design.update", "admin.mcp.drafts.pages.update"]],
    ["media_import_url", ["admin.media.import"]],
    ["media_list", ["admin.media.index", "admin.media.months"]],

    /** settings */
    [
        "settings_get",
        [
            "admin.settings.general.show",
            "admin.settings.datetime.show",
            "admin.settings.groups.products.show",
            "admin.settings.groups.merchandising.show",
            "admin.settings.groups.show",
            "admin.shippingZones.index",
            "admin.shippingZoneMethods.index",
            "admin.shippingMethods.index",
            "admin.shippingCalendar.show",
            "admin.taxRates.index",
            "admin.taxClasses.index",
        ],
    ],
    ["settings_update", ["admin.settings.general.update", "admin.settings.datetime.update", "admin.settings.groups.update"]],
    [
        "shipping_tax_update",
        [
            "admin.shippingZones.store",
            "admin.shippingZones.update",
            "admin.shippingMethods.store",
            "admin.shippingMethods.update",
            "admin.shippingZoneMethods.store",
            "admin.shippingZoneMethods.update",
            "admin.taxRates.store",
            "admin.taxRates.update",
            "admin.shippingMethods.estimatePreview",
        ],
    ],
    [
        "destructive_preview",
        [
            "admin.shippingZones.destroy",
            "admin.shippingMethods.destroy",
            "admin.shippingZoneMethods.destroy",
            "admin.taxRates.destroy",
            "admin.reviews.reply.destroy",
            "admin.shippingCalendar.update",
            "admin.shippingMethods.deliverySlots.update",
        ],
    ],
]);

/** The PUT twin of a PATCH route; MCP writes only through the PATCH one. */
const PUT_TWIN = "PUT twin of the PATCH route MCP uses";

/**
 * Admin routes deliberately never reachable over MCP although no gate refuses a grant, keyed by route
 * name with a short reason. §5.11's "off the policy forever" routes are here. A route here must not
 * be in {@link MCP_ROUTE_POLICY} or {@link MCP_ROUTES_PLANNED}; a route whose gates already refuse
 * grants (never-list capability or `mcp: "refuse"`) is never listed (`mcp_coverage.spec.ts`).
 */
export const MCP_ROUTES_DASHBOARD_ONLY: Readonly<Record<string, string>> = routeMap([
    ["off the policy forever (§5.11): jobs_get reads export status", ["admin.exports.show"]],
    ["off the policy forever (§5.11): order exports", ["admin.orders.exports.start", "admin.orders.exports.show"]],
    [
        "file downloads stay in the dashboard",
        [
            "admin.exports.download",
            "admin.orders.exports.download",
            "admin.orders.export",
            "admin.coupons.export",
            "admin.imports.template",
        ],
    ],
    ["moved to the Composer", ["admin.banners.store", "admin.banners.update", "admin.banners.destroy", "admin.banners.reorder"]],
    ["phase 2: refunds", ["admin.orders.refunds.store", "admin.orders.refunds.destroy", "admin.returns.refund"]],
    ["owner decision: marking orders paid", ["admin.orders.markPaid"]],
    ["payment gateways", ["admin.payment_gateways.index"]],
    ["membership", ["admin.membership.show", "admin.team.leave"]],
    [
        "design surface: the Composer and templates",
        [
            "admin.composer.status",
            "admin.composer.handoff",
            "admin.storefront.templates.index",
            "admin.storefront.template.update",
        ],
    ],
    ["page visibility stays with a person (§4.9.3)", ["admin.pages.visibility"]],
    ["not reachable (§5.8): SMS settings", ["admin.settings.sms.show", "admin.settings.sms.update", "admin.settings.sms.test"]],
    ["not reachable (§5.8): media settings", ["admin.settings.media.show", "admin.settings.media.update"]],
    ["not reachable (§5.8): branding", ["admin.settings.branding.show", "admin.settings.branding.update"]],
    [
        "the member's own notification inbox",
        [
            "admin.notifications.index",
            "admin.notifications.counts",
            "admin.notifications.unread",
            "admin.notifications.read",
            "admin.notifications.readAll",
            "admin.notifications.bulk",
        ],
    ],
    [
        PUT_TWIN,
        [
            "admin.products.update",
            "admin.variations.update",
            "admin.categories.update",
            "admin.tags.update",
            "admin.brands.update",
            "admin.attributes.update",
            "admin.terms.update",
            "admin.shippingClasses.update",
            "admin.coupons.update",
            "admin.taxClasses.update",
        ],
    ],
    [
        "not in the v1 tool catalog: product extras",
        [
            "admin.products.alerts",
            "admin.products.duplicate",
            "admin.products.favorite",
            "admin.products.unfavorite",
            "admin.products.pickerVariations",
            "admin.products.checkSlug",
            "admin.products.counts",
            "admin.products.distinctMetaKeys",
            "admin.products.restoreBatch",
            "admin.variations.store",
            "admin.variations.patch",
            "admin.variations.destroy",
        ],
    ],
    [
        "not in the v1 tool catalog: taxonomy detail and deletes",
        [
            "admin.categories.show",
            "admin.categories.destroy",
            "admin.tags.show",
            "admin.tags.destroy",
            "admin.brands.show",
            "admin.brands.destroy",
            "admin.attributes.show",
            "admin.attributes.destroy",
            "admin.terms.destroy",
            "admin.shippingClasses.show",
            "admin.shippingClasses.destroy",
            "admin.taxClasses.show",
            "admin.taxClasses.store",
            "admin.taxClasses.patch",
            "admin.taxClasses.destroy",
        ],
    ],
    ["not in the v1 tool catalog: review deletes", ["admin.reviews.destroy"]],
    [
        "not in the v1 tool catalog: product export management",
        [
            "admin.exports.cancel",
            "admin.exports.destroy",
            "admin.exports.count",
            "admin.exports.history",
            "admin.exports.preview",
            "admin.exports.presets.index",
            "admin.exports.presets.store",
            "admin.exports.presets.update",
            "admin.exports.presets.destroy",
        ],
    ],
    [
        "product imports stay in the dashboard",
        [
            "admin.imports.upload",
            "admin.imports.preview",
            "admin.imports.start",
            "admin.imports.show",
            "admin.imports.changes",
            "admin.imports.errors",
            "admin.imports.history",
            "admin.imports.cancel",
            "admin.imports.retryFailed",
            "admin.imports.retryRow",
            "admin.imports.rollback",
        ],
    ],
    [
        "not in the v1 tool catalog: recommendation tuning",
        [
            "admin.recommendations.settings.show",
            "admin.recommendations.settings.update",
            "admin.recommendations.products.show",
            "admin.recommendations.products.update",
            "admin.recommendations.categories.index",
            "admin.recommendations.categories.show",
            "admin.recommendations.categories.update",
            "admin.recommendations.explain",
        ],
    ],
    [
        "not in the v1 tool catalog: reports outside report_run",
        [
            "admin.reports.audience.vitals",
            "admin.reports.coupons_stats",
            "admin.reports.recommendations",
            "admin.reports.recommendations.products",
            "admin.reports.recommendations.search_terms",
            "admin.reports.recommendations.widgets",
            "admin.insights.regional.province",
        ],
    ],
    [
        "not in the v1 tool catalog: order editing",
        [
            "admin.orders.store",
            "admin.orders.update",
            "admin.orders.put",
            "admin.orders.destroy",
            "admin.orders.batch",
            "admin.orders.header.update",
            "admin.orders.meta.upsert",
            "admin.orders.meta.delete",
            "admin.orders.recalculate",
            "admin.orders.resendConfirmation",
            "admin.orders.coupons.apply",
            "admin.orders.coupons.remove",
            "admin.orders.fees.create",
            "admin.orders.fees.delete",
            "admin.orders.lineItems.create",
            "admin.orders.lineItems.update",
            "admin.orders.lineItems.delete",
            "admin.orders.shippingLines.create",
            "admin.orders.shippingLines.update",
            "admin.orders.shippingLines.delete",
            "admin.orders.notes.destroy",
        ],
    ],
    ["not in the v1 tool catalog: payment and refund detail", ["admin.payment_attempts.show", "admin.orders.refunds.show"]],
    [
        "not in the v1 tool catalog: customer account management",
        [
            "admin.customers.patch",
            "admin.customers.destroy",
            "admin.customers.restore",
            "admin.customers.batch",
            "admin.customers.merge",
            "admin.customers.convertToAccount",
            "admin.customers.sendPasswordReset",
            "admin.customers.counts",
            "admin.customers.downloads",
            "admin.customers.status.history",
            "admin.customers.notes.update",
            "admin.customers.notes.destroy",
            "admin.customer-tags.index",
            "admin.customer-tags.destroy",
        ],
    ],
    [
        "not in the v1 tool catalog: customer marketing consent",
        ["admin.customers.marketing.update", "admin.customers.marketing.history"],
    ],
    [
        "not in the v1 tool catalog: customer segments",
        [
            "admin.customer-segments.index",
            "admin.customer-segments.store",
            "admin.customer-segments.update",
            "admin.customer-segments.destroy",
        ],
    ],
    [
        "not in the v1 tool catalog: coupon extras",
        ["admin.coupons.show", "admin.coupons.destroy", "admin.coupons.batch", "admin.coupons.counts"],
    ],
    [
        "not in the v1 tool catalog: merchandising detail and deletes",
        [
            "admin.deals.show",
            "admin.deals.destroy",
            "admin.deals.bulk",
            "admin.collections.show",
            "admin.collections.destroy",
            "admin.banners.show",
        ],
    ],
    [
        "not in the v1 tool catalog: page editing goes through draft_update",
        [
            "admin.pages.show",
            "admin.pages.update",
            "admin.pages.destroy",
            "admin.pages.restore",
            "admin.pages.permanent",
            "admin.pages.duplicate",
            "admin.pages.references",
            "admin.pages.bulk",
            "admin.pages.recommended",
        ],
    ],
    [
        "not in the v1 tool catalog: media library management",
        [
            "admin.media.store",
            "admin.media.show",
            "admin.media.update",
            "admin.media.destroy",
            "admin.media.move",
            "admin.media.overview",
            "admin.media.references",
            "admin.media.folders.store",
            "admin.media.folders.update",
            "admin.media.folders.destroy",
            "admin.media.folders.reorder",
        ],
    ],
    [
        "not in the v1 tool catalog: shipping and tax detail",
        [
            "admin.shippingZones.show",
            "admin.shippingMethods.show",
            "admin.shippingMethods.deliverySlots.show",
            "admin.taxRates.show",
        ],
    ],
    ["not in the v1 tool catalog: shop profile (shop_overview reads /mcp/context)", ["admin.shop.show"]],
    ["not in the v1 tool catalog: link resolution", ["admin.links.resolve"]],
    ["not in the v1 tool catalog: message log", ["admin.messages.index"]],
]);
