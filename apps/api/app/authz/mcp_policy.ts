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
 */

/** What a route needs from the grant: the policy decides, not the HTTP method. */
export type McpAccess = "read" | "write";

/**
 * How a route treats customer identity (mandatory for every entry):
 * - `count`: identity rows are counted against `customer_rows_per_day` and logged; `rows` says where
 *   they are in the body (`one` = the whole `data` object is one row) and `idField` names the id.
 * - `mask`: the listed fields (dotted paths inside each row) are removed from the response.
 * - `none`: the response carries no identity; `reason` says why.
 */
export type McpPii =
    | { mode: "count"; rows: "data" | "data.items" | "data.rows" | "one"; idField: string }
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
