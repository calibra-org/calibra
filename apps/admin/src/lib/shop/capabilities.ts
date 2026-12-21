/**
 * The role gates of the admin UI (`docs/multi-workspace.md` §4.2, §5.2.7), read only from the
 * capabilities `GET /admin/membership` returns for the caller's role. The matrix itself lives in the
 * API (`app/authz/capabilities.ts`); nothing here restates which role holds what, so the two
 * cannot drift. Pure, so the gating rules are unit tested.
 */

export type MemberRole = "owner" | "admin" | "staff";

/** Every capability of the API's matrix. Unknown names (an older API) count as refused. */
export type Capability =
    | "analytics.view"
    | "catalog.manage"
    | "orders.manage"
    | "sales_invoices.manage"
    | "customers.manage"
    | "customers.impersonate"
    | "marketing.manage"
    | "content.manage"
    | "posts.publish"
    | "design.manage"
    | "settings.view"
    | "settings.manage"
    | "payments.manage"
    | "team.manage"
    | "owners.manage"
    | "billing.view"
    | "billing.manage"
    | "domains.manage"
    | "shop.close"
    | "ownership.transfer"
    | "profile.self"
    | "ai.connect"
    | "ai.manage"
    | "ai.policy"
    | "support.use"
    | "support.view_all";

/** One entry of the membership's `capabilities`. */
export interface CapabilityGrant {
    allowed: boolean;
    required?: MemberRole;
}

export type CapabilityMap = Readonly<Record<string, CapabilityGrant | undefined>>;

/** Whether the map grants `capability`. A missing entry is a refusal (fail closed). */
export function isAllowed(capabilities: CapabilityMap | null | undefined, capability: Capability): boolean {
    return capabilities?.[capability]?.allowed === true;
}

/**
 * The role a refused capability needs (for "Only owners can …" copy), or `null` when it is allowed.
 * A refusal without a named role (an entry missing from an older API) reads as `owner`, the
 * strictest.
 */
export function refusalOf(capabilities: CapabilityMap | null | undefined, capability: Capability): MemberRole | null {
    const grant = capabilities?.[capability];
    if (grant?.allowed === true) return null;
    return grant?.required ?? "owner";
}

/** Items carrying an optional capability, filtered to the ones the caller holds. */
export function filterByCapability<T extends { capability?: Capability }>(
    items: readonly T[],
    capabilities: CapabilityMap | null | undefined,
): T[] {
    return items.filter((item) => item.capability === undefined || isAllowed(capabilities, item.capability));
}
