import { atLeast, type MemberRole } from "#authz/roles";

/**
 * The single authorization matrix of a shop's team (`docs/multi-workspace.md` §4.2): the lowest
 * membership role that holds each capability. Route gates (`member({ can })` in the admin route
 * files), the response filters (subscription invoice fields, payment gateway settings) and
 * `GET /admin/membership` all read this table, so the API and the admin UI cannot drift.
 * `tests/functional/authz/route_roles.spec.ts` walks the router and fails on any `/api/v1/admin/*`
 * route without a gate.
 */
export const CAPABILITY_MIN_ROLE = {
    /** Dashboard, reports, insights. */
    "analytics.view": "staff",
    /** Products, taxonomy, merchandising, recommendations, review replies, links, imports and exports. */
    "catalog.manage": "staff",
    /** Orders, refunds, returns, notes, order exports, payment attempts (read). */
    "orders.manage": "staff",
    /** Customers, their notes, tags, segments and actions without choosing a password. */
    "customers.manage": "staff",
    /** "View as customer" and every path where the operator chooses a shopper's password. */
    "customers.impersonate": "admin",
    /** Coupons, segments, the message delivery log. */
    "marketing.manage": "staff",
    /** Pages, posts, post taxonomy and media. */
    "content.manage": "staff",
    /**
     * Anything that changes what shoppers see of the blog: publish, schedule, unschedule, visibility,
     * version restore, pin order, trash of a live or scheduled post, and live-affecting meta on one.
     * Staff write drafts; an admin publishes.
     */
    "posts.publish": "admin",
    /** The storefront Composer (theme and banners included) and templates. */
    "design.manage": "admin",
    /** Settings reads without secrets that day-to-day screens need. */
    "settings.view": "staff",
    /** Every settings write and every settings read that carries provider configuration. */
    "settings.manage": "admin",
    /** Payment gateway configuration (show, update, reorder, masked settings on the index). */
    "payments.manage": "admin",
    /** The team: list, invite, resend, revoke, change roles of non-owners, remove. */
    "team.manage": "admin",
    /** Grant or revoke the owner role, invite as owner, remove an owner. */
    "owners.manage": "owner",
    /** The subscription summary the trial banner needs. */
    "billing.view": "staff",
    /** Open invoices and payment instructions on the subscription. */
    "billing.manage": "owner",
    /** The shop's own domains (Settings → Domains). */
    "domains.manage": "admin",
    /** Close the shop. */
    "shop.close": "owner",
    /** Transfer ownership. */
    "ownership.transfer": "owner",
    /** The member's own profile and notifications. */
    "profile.self": "staff",
    /**
     * Connect AI apps to this shop, create and revoke own personal tokens, see own connections, AI
     * activity and approvals (`docs/mcp.md` §3.3). Never reachable over MCP (`MCP_NEVER`).
     */
    "ai.connect": "staff",
    /** See and revoke every AI connection of the shop, see all AI activity, approve AI plans. */
    "ai.manage": "admin",
    /** The AI policy: the kill switch, staff mode, budgets, self-approval, unverified apps, media hosts. */
    "ai.policy": "owner",
    /**
     * Raayti Support (`docs/support.md` §2): open tickets, reply, solve, rate, follow incidents, and see
     * one's own tickets, the ones shared with the shop and the ones one is CC'd on.
     */
    "support.use": "staff",
    /** See and act on every support ticket of the shop, shared or not (owner decision §7.1). */
    "support.view_all": "admin",
    /**
     * Sales invoices and proformas (`docs/invoices.md` §5): create, edit, send, renew, cancel and read
     * them, and read the invoice settings the editor needs. Editing those settings is `settings.manage`.
     */
    "sales_invoices.manage": "staff",
} as const satisfies Record<string, MemberRole>;

export type Capability = keyof typeof CAPABILITY_MIN_ROLE;

export const CAPABILITIES = Object.keys(CAPABILITY_MIN_ROLE) as Capability[];

/** One entry of {@link capabilitiesFor}. */
export type CapabilityGrant = { allowed: true } | { allowed: false; required: MemberRole };

/** Whether `role` holds `capability`. A shopper or unknown role holds none. */
export function can(role: string | null | undefined, capability: Capability): boolean {
    return atLeast(role, CAPABILITY_MIN_ROLE[capability]);
}

/** Every capability for `role`, with the role a refused one needs (the admin UI gates on this only). */
export function capabilitiesFor(role: string | null | undefined): Record<Capability, CapabilityGrant> {
    const out = {} as Record<Capability, CapabilityGrant>;
    for (const capability of CAPABILITIES) {
        const required = CAPABILITY_MIN_ROLE[capability];
        out[capability] = atLeast(role, required) ? { allowed: true } : { allowed: false, required };
    }
    return out;
}
