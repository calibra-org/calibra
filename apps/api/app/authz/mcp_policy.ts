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
    refused: ["tax", "blog"],
} as const;

const NO_IDENTITY_AGGREGATE: McpPii = { mode: "none", reason: "aggregates only; no customer rows" };
/** Order list columns that hold the buyer's contact details. */
const ORDER_IDENTITY_FILTERS = ["billing_email"] as const;
const REPORT: McpRoutePolicy = { access: "read", pii: NO_IDENTITY_AGGREGATE, limiter: "mcp_reports" };

/** A `none` declaration with its reason. */
function none(reason: string): McpPii {
    return { mode: "none", reason };
}

const CATALOG_ROWS = none("catalog rows only");
const TAXONOMY_ROWS = none("taxonomy terms only");
const SHOP_CONFIG = none("shop configuration only");
const NO_BODY = none("answers 204 with no body");
const MERCHANDISING_ROWS = none("deals and collections reference products, never customers");
const CONTENT_ROWS = none("pages, posts and media only");
const REORDERED = none("answers the new order of the rows");

/** A product review as the admin sees it: the reviewer's email is identity the AI never reads. */
const REVIEW_MASK: McpPii = { mode: "mask", fields: ["reviewer_email"] };
/** A return request as the admin sees it: `customer` keeps the id and name, never the phone. */
const RETURN_MASK: McpPii = { mode: "mask", fields: ["customer.phone"] };
/**
 * The full admin order answered by an order write. `admin.orders.show` counts the read instead;
 * a write answers the same shape, so it is masked rather than counted, or a no-op write would read
 * an order's contact details for free. Both postal addresses go whole (street, city, postcode and
 * the recipient with them): the customer is left as `customer { id, first_name, last_name }`.
 */
const ORDER_WRITE_MASK: McpPii = {
    mode: "mask",
    fields: [
        "billing_email",
        "billing_address",
        "shipping_address",
        "customer.phone",
        "customer.email",
        "ip_address",
        "user_agent",
    ],
};
/**
 * The customer answered by a customer update, the same row `admin.customers.show` counts: masked for
 * the same reason as {@link ORDER_WRITE_MASK}. A grant creates guests only (no account, no invite),
 * so a create answers no `user`.
 */
const CUSTOMER_WRITE_MASK: McpPii = { mode: "mask", fields: ["phone", "user.email"] };
const CUSTOMER_CREATE_MASK: McpPii = { mode: "mask", fields: ["phone"] };
/**
 * The sales invoice a draft write answers (`docs/invoices.md` §5.5). `admin.sales_invoices.show`
 * counts the read; a write answers the same document, so it is masked rather than counted, or a no-op
 * save would read the buyer's contact and legal identity for free. The buyer keeps the names.
 */
export const SALES_INVOICE_WRITE_MASK: McpPii = {
    mode: "mask",
    fields: [
        "buyer.phone",
        "buyer.national_code",
        "buyer.company_national_id",
        "buyer.economic_code",
        "buyer.registration_number",
        "buyer.postal_code",
        "address",
        "sms_recipient",
    ],
};
/** A sales-invoice read: each document names its buyer, counted by the customer it belongs to. */
const SALES_INVOICE_ROWS: McpPii = { mode: "count", rows: "data", idField: "customer_id" };
const SALES_INVOICE_ONE: McpPii = { mode: "count", rows: "one", idField: "customer_id" };
/**
 * A document's history: `sent` / `resent` name the texted number (partly masked) and `cancelled` the
 * member's free-text reason, which can name the customer.
 */
const SALES_INVOICE_EVENT_MASK: McpPii = { mode: "mask", fields: ["payload.recipient", "payload.reason"] };

/** Customer notes name their author by email, which may be a shopper's account. */
const NOTE_AUTHOR_MASK: McpPii = { mode: "mask", fields: ["author.email"] };
/** Timeline and status-history rows name their actor by email, which may be the shopper's own. */
const ACTOR_EMAIL_MASK: McpPii = { mode: "mask", fields: ["actor.email"] };
/** A coupon's email restrictions are shoppers' addresses (as on the coupon list). */
const COUPON_MASK: McpPii = { mode: "mask", fields: ["email_restrictions"] };

const TRASH: readonly AiBudgetMetric[] = ["trash_per_day"];
const DISCOUNT_BUDGETS: readonly AiBudgetMetric[] = ["coupon_max_percent", "coupon_max_fixed_rial"];
/** A deal is a discount and sets its target's selling price while it runs. */
const DEAL_BUDGETS: readonly AiBudgetMetric[] = [...DISCOUNT_BUDGETS, "price_drift_max_pct"];
/** A destructive_preview route: always a claimed plan operation (§5.8). */
const DESTRUCTIVE: McpRoutePolicy = { access: "write", tier: 2, pii: NO_BODY, budgets: TRASH };
const DESTRUCTIVE_REPLACE: McpRoutePolicy = { access: "write", tier: 2, pii: SHOP_CONFIG };

/**
 * The allowlist, keyed by route name (`router.toJSON()`): exactly the routes behind the §5 "API"
 * columns (§5.11). WP-1 wrote the wave-1 tools' entries; WP-7 completed it for the whole v1 catalog,
 * so most entries are also in {@link MCP_ROUTES_PLANNED} until their tool ships.
 *
 * `pii` departs from §5.11 where a route answers the identity it would otherwise read for free: a
 * write that answers the full order or customer, review rows (`reviewer_email`), note and timeline
 * actors, and payment attempts (`card_pan_masked`) are masked rather than `none`.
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
    "admin.mcp.drafts.posts.show": { access: "read", pii: CONTENT_ROWS },
    "admin.mcp.drafts.posts.update": { access: "write", pii: CONTENT_ROWS },
    "admin.media.import": { access: "write", pii: { mode: "none", reason: "stores an image; answers the media row" } },

    "admin.orders.counts": {
        access: "read",
        pii: { mode: "none", reason: "counts by status only" },
        unfilterable: ORDER_IDENTITY_FILTERS,
    },

    /** core: search */
    "admin.links.search": { access: "read", pii: { mode: "none", reason: "catalog and content link targets only" } },
    "admin.customers.index": { access: "read", pii: { mode: "count", rows: "data", idField: "id" } },
    "admin.coupons.index": {
        access: "read",
        pii: { mode: "none", reason: "list rows carry email_restrictions_count, never the addresses" },
    },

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

    /** catalog: product_get, product_create, product_update, product_trash */
    "admin.products.show": { access: "read", pii: CATALOG_ROWS },
    "admin.variations.index": { access: "read", pii: CATALOG_ROWS },
    "admin.products.performance": { access: "read", pii: NO_IDENTITY_AGGREGATE },
    "admin.products.store": { access: "write", pii: CATALOG_ROWS, budgets: ["products_touched_per_day"] },
    "admin.products.patch": {
        access: "write",
        pii: CATALOG_ROWS,
        budgets: ["products_touched_per_day", "price_drift_max_pct"],
    },
    "admin.products.destroy": { access: "write", pii: CATALOG_ROWS, budgets: TRASH },
    "admin.products.restore": { access: "write", pii: CATALOG_ROWS },

    /** catalog: products_bulk_preview applies through plan_apply */
    "admin.products.batch": {
        access: "write",
        tier: 2,
        pii: CATALOG_ROWS,
        budgets: ["price_drift_max_pct", "trash_per_day"],
    },

    /** catalog: variations_upsert, inventory_adjust */
    "admin.variations.batch": { access: "write", planAbove: 20, pii: CATALOG_ROWS, budgets: ["price_drift_max_pct"] },
    "admin.products.inventory": { access: "read", pii: CATALOG_ROWS },
    "admin.products.inventory.update": { access: "write", pii: CATALOG_ROWS },

    /** catalog: taxonomy_list, taxonomy_upsert */
    "admin.categories.index": { access: "read", pii: TAXONOMY_ROWS },
    "admin.tags.index": { access: "read", pii: TAXONOMY_ROWS },
    "admin.brands.index": { access: "read", pii: TAXONOMY_ROWS },
    "admin.attributes.index": { access: "read", pii: TAXONOMY_ROWS },
    "admin.terms.index": { access: "read", pii: TAXONOMY_ROWS },
    "admin.shippingClasses.index": { access: "read", pii: TAXONOMY_ROWS },
    "admin.categories.store": { access: "write", pii: TAXONOMY_ROWS },
    "admin.categories.patch": { access: "write", pii: TAXONOMY_ROWS },
    "admin.tags.store": { access: "write", pii: TAXONOMY_ROWS },
    "admin.tags.patch": { access: "write", pii: TAXONOMY_ROWS },
    "admin.brands.store": { access: "write", pii: TAXONOMY_ROWS },
    "admin.brands.patch": { access: "write", pii: TAXONOMY_ROWS },
    "admin.attributes.store": { access: "write", pii: TAXONOMY_ROWS },
    "admin.attributes.patch": { access: "write", pii: TAXONOMY_ROWS },
    "admin.terms.store": { access: "write", pii: TAXONOMY_ROWS },
    "admin.terms.patch": { access: "write", pii: TAXONOMY_ROWS },
    "admin.shippingClasses.store": { access: "write", pii: TAXONOMY_ROWS },
    "admin.shippingClasses.patch": { access: "write", pii: TAXONOMY_ROWS },

    /** catalog: products_export_start (starts a job, changes no shop data) */
    "admin.exports.start": { access: "read", pii: none("answers the job id and status; the file stays in the dashboard") },

    /** catalog: reviews_list, review_moderate (a grant's reply is stored as a draft) */
    "admin.reviews.index": { access: "read", pii: REVIEW_MASK },
    "admin.reviews.counts": { access: "read", pii: none("counts by status only") },
    "admin.reviews.update": { access: "write", pii: REVIEW_MASK },
    "admin.reviews.reply.store": { access: "write", pii: REVIEW_MASK },
    "admin.reviews.reply.update": { access: "write", pii: REVIEW_MASK },

    /** orders: order_get */
    "admin.orders.show": { access: "read", pii: { mode: "count", rows: "one", idField: "id" } },
    "admin.orders.notes.index": { access: "read", pii: none("staff notes; authors by display name only") },
    "admin.orders.history.index": { access: "read", pii: none("status changes; actors by display name only") },
    "admin.orders.refunds.index": { access: "read", pii: none("refund amounts and states only") },
    "admin.orders.customerStats": { access: "read", pii: NO_IDENTITY_AGGREGATE },
    "admin.payment_attempts.index": { access: "read", pii: { mode: "mask", fields: ["card_pan_masked"] } },

    /** orders: order_update_status, order_update_address, order_add_note */
    "admin.orders.status": { access: "write", pii: ORDER_WRITE_MASK },
    "admin.orders.markShipped": { access: "write", pii: ORDER_WRITE_MASK },
    "admin.shippingCarriers.index": { access: "read", pii: SHOP_CONFIG },
    "admin.orders.address.update": { access: "write", pii: ORDER_WRITE_MASK },
    "admin.orders.notes.store": { access: "write", pii: none("answers the staff note just written") },

    /** sales invoices (`docs/invoices.md` §5.5): sales_invoices_list, sales_invoice_get */
    "admin.sales_invoices.index": { access: "read", pii: SALES_INVOICE_ROWS, unfilterable: ["customer_id"] },
    "admin.sales_invoices.counts": {
        access: "read",
        pii: { mode: "none", reason: "tab counts only; a grant's buyer search `q` is refused by the controller" },
        unfilterable: ["customer_id"],
    },
    "admin.sales_invoices.show": { access: "read", pii: SALES_INVOICE_ONE },
    "admin.sales_invoices.versions.show": { access: "read", pii: SALES_INVOICE_ONE },
    "admin.sales_invoices.events": { access: "read", pii: SALES_INVOICE_EVENT_MASK },
    "admin.settings.sales_invoices.show": { access: "read", pii: none("shop defaults and seller identity") },

    /** sales invoices: sales_invoice_create_draft, sales_invoice_update_draft (drafts only) */
    "admin.sales_invoices.store": { access: "write", pii: SALES_INVOICE_WRITE_MASK },
    "admin.sales_invoices.update": { access: "write", pii: SALES_INVOICE_WRITE_MASK },

    /** orders: returns_search, return_update (refunds are phase 2) */
    "admin.returns.index": { access: "read", pii: RETURN_MASK },
    "admin.returns.counts": { access: "read", pii: none("counts by status only") },
    "admin.returns.show": { access: "read", pii: RETURN_MASK },
    "admin.returns.approve": { access: "write", pii: RETURN_MASK },
    "admin.returns.reject": { access: "write", pii: RETURN_MASK },
    "admin.returns.receive": { access: "write", pii: RETURN_MASK },

    /** customers: customer_get (full PII, counted on the profile read) */
    "admin.customers.show": { access: "read", pii: { mode: "count", rows: "one", idField: "id" } },
    "admin.customers.stats": { access: "read", pii: NO_IDENTITY_AGGREGATE },
    "admin.customers.timeline": { access: "read", pii: ACTOR_EMAIL_MASK },
    "admin.customers.notes.index": { access: "read", pii: NOTE_AUTHOR_MASK },
    "admin.customers.marketing.show": { access: "read", pii: none("opt-in flags and dates only") },

    /** customers: customer_create, customer_update (no phone or email changes; attach creates a missing tag) */
    "admin.customers.store": { access: "write", pii: CUSTOMER_CREATE_MASK },
    "admin.customers.update": { access: "write", pii: CUSTOMER_WRITE_MASK },
    "admin.customers.tags.attach": { access: "write", pii: none("answers the tag") },
    "admin.customers.tags.detach": { access: "write", pii: NO_BODY },
    "admin.customers.notes.store": { access: "write", pii: NOTE_AUTHOR_MASK },
    "admin.customers.status.update": { access: "write", pii: none("answers the status change without its actor") },

    /** marketing: coupons_search, coupon_upsert */
    "admin.coupons.codeCheck": { access: "read", pii: none("whether a code is free") },
    "admin.coupons.redemptions": { access: "read", pii: { mode: "mask", fields: ["email_snapshot"] } },
    "admin.coupons.store": { access: "write", pii: COUPON_MASK, budgets: DISCOUNT_BUDGETS },
    "admin.coupons.patch": { access: "write", pii: COUPON_MASK, budgets: DISCOUNT_BUDGETS },
    "admin.coupons.test": { access: "read", pii: none("a dry run on a synthetic cart") },

    /** marketing: merchandising_list, merchandising_upsert */
    "admin.deals.index": { access: "read", pii: MERCHANDISING_ROWS },
    "admin.collections.index": { access: "read", pii: MERCHANDISING_ROWS },
    "admin.deals.store": { access: "write", pii: MERCHANDISING_ROWS, budgets: DEAL_BUDGETS },
    "admin.deals.update": { access: "write", pii: MERCHANDISING_ROWS, budgets: DEAL_BUDGETS },
    "admin.collections.store": { access: "write", pii: MERCHANDISING_ROWS },
    "admin.collections.update": { access: "write", pii: MERCHANDISING_ROWS },
    "admin.collections.preview": { access: "read", pii: CATALOG_ROWS },

    /** marketing: reorder (the drag-and-drop endpoints) */
    "admin.categories.reorder": { access: "write", pii: REORDERED },
    "admin.terms.reorder": { access: "write", pii: REORDERED },
    "admin.deals.reorder": { access: "write", pii: REORDERED },
    "admin.collections.reorder": { access: "write", pii: REORDERED },
    "admin.taxRates.reorder": { access: "write", pii: REORDERED },
    "admin.shippingZoneMethods.reorder": { access: "write", pii: REORDERED },

    /** content: pages_list, page_create, media_list */
    "admin.pages.index": { access: "read", pii: CONTENT_ROWS },
    "admin.pages.counts": { access: "read", pii: none("counts by status only") },
    "admin.pages.presets": { access: "read", pii: CONTENT_ROWS },
    "admin.pages.slugCheck": { access: "read", pii: none("whether a slug is free") },
    "admin.pages.store": { access: "write", pii: CONTENT_ROWS },
    /** content: posts_list, post_create, post_taxonomy_list (blog spec §3.12; rows carry no author name) */
    "admin.posts.index": { access: "read", pii: CONTENT_ROWS },
    "admin.posts.counts": { access: "read", pii: none("counts by status only") },
    "admin.posts.store": { access: "write", pii: CONTENT_ROWS },
    "admin.post_categories.index": { access: "read", pii: TAXONOMY_ROWS },
    "admin.post_tags.index": { access: "read", pii: TAXONOMY_ROWS },
    "admin.media.index": { access: "read", pii: CONTENT_ROWS },
    "admin.media.months": { access: "read", pii: none("upload months only") },

    /** settings: settings_get, settings_update (the tax group is read-only, §5.8) */
    "admin.settings.general.show": { access: "read", pii: SHOP_CONFIG },
    "admin.settings.datetime.show": { access: "read", pii: SHOP_CONFIG },
    "admin.settings.groups.products.show": { access: "read", pii: SHOP_CONFIG },
    "admin.settings.groups.merchandising.show": { access: "read", pii: SHOP_CONFIG },
    "admin.settings.groups.show": {
        access: "read",
        params: { group: [...MCP_SETTINGS_GROUPS.allowed, ...MCP_SETTINGS_GROUPS.refused] },
        pii: SHOP_CONFIG,
    },
    "admin.settings.general.update": { access: "write", pii: SHOP_CONFIG },
    "admin.settings.datetime.update": { access: "write", pii: SHOP_CONFIG },
    "admin.settings.groups.update": { access: "write", params: { group: MCP_SETTINGS_GROUPS.allowed }, pii: SHOP_CONFIG },

    /** settings: shipping and tax reads (settings_get) and shipping_tax_update */
    "admin.shippingZones.index": { access: "read", pii: SHOP_CONFIG },
    "admin.shippingZoneMethods.index": { access: "read", pii: SHOP_CONFIG },
    "admin.shippingMethods.index": { access: "read", pii: SHOP_CONFIG },
    "admin.shippingCalendar.show": { access: "read", pii: SHOP_CONFIG },
    "admin.taxRates.index": { access: "read", pii: SHOP_CONFIG },
    "admin.taxClasses.index": { access: "read", pii: SHOP_CONFIG },
    "admin.shippingZones.store": { access: "write", pii: SHOP_CONFIG },
    "admin.shippingZones.update": { access: "write", pii: SHOP_CONFIG },
    "admin.shippingMethods.store": { access: "write", pii: SHOP_CONFIG },
    "admin.shippingMethods.update": { access: "write", pii: SHOP_CONFIG },
    "admin.shippingZoneMethods.store": { access: "write", pii: SHOP_CONFIG },
    "admin.shippingZoneMethods.update": { access: "write", pii: SHOP_CONFIG },
    "admin.taxRates.store": { access: "write", pii: SHOP_CONFIG },
    "admin.taxRates.update": { access: "write", pii: SHOP_CONFIG },
    "admin.shippingMethods.estimatePreview": { access: "read", pii: none("rates for a synthetic cart") },

    /** settings: destructive_preview applies through plan_apply */
    "admin.shippingZones.destroy": DESTRUCTIVE,
    "admin.shippingMethods.destroy": DESTRUCTIVE,
    "admin.shippingZoneMethods.destroy": DESTRUCTIVE,
    "admin.taxRates.destroy": DESTRUCTIVE,
    "admin.reviews.reply.destroy": { access: "write", tier: 2, pii: REVIEW_MASK, budgets: TRASH },
    "admin.shippingCalendar.update": DESTRUCTIVE_REPLACE,
    "admin.shippingMethods.deliverySlots.update": DESTRUCTIVE_REPLACE,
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
 * Raayti Support's v1.5 tools (`docs/support.md` §5): a shop's AI assistant lists, reads, opens and
 * answers tickets; a body written over MCP is stored with `channel` / `source` `mcp` and marked in
 * the thread.
 *
 * The sales-invoice tools (`docs/invoices.md` §5.5): an AI app lists and reads documents and writes
 * drafts only; a person sends. The draft-only rule, the kind lock, the buyer-phone lock and the DLP
 * checks are enforced by the sales-invoice service, so they hold before the tools ship.
 */
export const MCP_ROUTES_PLANNED: Readonly<Record<string, string>> = routeMap<string>([
    ["support_tickets_list", ["admin.support.index", "admin.support.counts"]],
    ["support_ticket_get", ["admin.support.show"]],
    ["support_ticket_create", ["admin.support.meta", "admin.support.store"]],
    ["support_ticket_reply", ["admin.support.reply"]],
    ["sales_invoices_list", ["admin.sales_invoices.index", "admin.sales_invoices.counts"]],
    ["sales_invoice_get", ["admin.sales_invoices.show", "admin.sales_invoices.versions.show", "admin.sales_invoices.events"]],
    ["sales_invoice_create_draft", ["admin.sales_invoices.store", "admin.settings.sales_invoices.show"]],
    ["sales_invoice_update_draft", ["admin.sales_invoices.update"]],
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
    [
        "پیوست، رضایت، دسترسی موقت، حضور و تنظیمات اعلان ابزار انسانی داشبورد هستند",
        [
            "admin.support.upload",
            "admin.support.download",
            "admin.support.csat",
            "admin.support.update",
            "admin.support.read",
            "admin.support.cancel",
            "admin.support.solve",
            "admin.support.escalate",
            "admin.support.followup",
            "admin.support.deflect",
            "admin.support.suggest",
            "admin.support.incident_subscribe",
            "admin.support.incident_unsubscribe",
            "admin.support.typing",
            "admin.support.preferences",
            "admin.support.preferences_update",
        ],
    ],
    [
        "deleting, copying and the buyer-phone lookup stay with a person (an identity oracle otherwise)",
        ["admin.sales_invoices.destroy", "admin.sales_invoices.duplicate", "admin.sales_invoices.customer_match"],
    ],
    [
        "a person sends, renews and cancels; the link is a payable credential (docs/invoices.md §5.5)",
        [
            "admin.sales_invoices.send",
            "admin.sales_invoices.renew",
            "admin.sales_invoices.rotate_link",
            "admin.sales_invoices.cancel",
            "admin.sales_invoices.check_payment",
            "admin.sales_invoices.link",
            "admin.sales_invoices.pdf",
        ],
    ],
    ["settings writes: the invoice defaults and the seller identity", ["admin.settings.sales_invoices.update"]],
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
    ["not reachable (§5.8): branding", ["admin.settings.branding.show"]],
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
            /** `customers.tags.attach` creates a missing tag by name, so no tool makes a bare tag. */
            "admin.customer-tags.store",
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
        ["admin.deals.show", "admin.deals.destroy", "admin.deals.bulk", "admin.collections.show", "admin.collections.destroy"],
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
        "posts: grants edit through /mcp/drafts/posts; the rest stays in the dashboard in v1",
        [
            "admin.posts.show",
            "admin.posts.slug_check",
            "admin.posts.update",
            "admin.posts.destroy",
            "admin.posts.restore",
            "admin.posts.permanent",
            "admin.posts.duplicate",
            "admin.posts.references",
            "admin.posts.bulk",
            "admin.posts.draft",
            "admin.posts.draft.discard",
            "admin.posts.versions.index",
            "admin.posts.versions.show",
            "admin.posts.preview_token",
        ],
    ],
    [
        "post taxonomy is edited in the dashboard",
        [
            "admin.post_categories.store",
            "admin.post_categories.update",
            "admin.post_categories.destroy",
            "admin.post_categories.reorder",
            "admin.post_tags.store",
            "admin.post_tags.update",
            "admin.post_tags.destroy",
            "admin.post_tags.merge",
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
    [
        "blog comments are moderated by people in the dashboard (shoppers' words; not in the v1 tool catalog)",
        [
            "admin.post_comments.index",
            "admin.post_comments.counts",
            "admin.post_comments.show",
            "admin.post_comments.update",
            "admin.post_comments.destroy",
            "admin.post_comments.reply",
            "admin.post_comments.bulk",
        ],
    ],
    ["not in the v1 tool catalog: link resolution", ["admin.links.resolve"]],
    ["not in the v1 tool catalog: message log", ["admin.messages.index"]],
]);
