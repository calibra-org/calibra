import type { AuthInfo } from "@modelcontextprotocol/server";

import type { Capability, GrantInfo } from "../tools/types";

import type { IntrospectionActive, MemberRole } from "./introspection_types";

/**
 * The grant a request acts as, read back from `AuthInfo.extra` (set by the verifier), and the role
 * matrix the tool list is filtered by.
 */

const RANK: Readonly<Record<MemberRole, number>> = { staff: 1, admin: 2, owner: 3 };

/**
 * The minimum role of each capability a tool may need, mirrored from `CAPABILITY_MIN_ROLE` in
 * `apps/api/app/authz/capabilities.ts` (`capabilities.test.ts` checks the two agree). The API
 * re-checks the member's current role on every call; this only shapes the tool list.
 */
export const CAPABILITY_MIN_ROLE: Readonly<Record<Capability, MemberRole>> = {
    "analytics.view": "staff",
    "catalog.manage": "staff",
    "orders.manage": "staff",
    "sales_invoices.manage": "staff",
    "customers.manage": "staff",
    "marketing.manage": "staff",
    "content.manage": "staff",
    "design.manage": "admin",
    "settings.view": "staff",
    "settings.manage": "admin",
    "profile.self": "staff",
};

/** Every tool capability `role` holds. */
export function capabilitiesFor(role: MemberRole): ReadonlySet<Capability> {
    const held = new Set<Capability>();
    for (const [capability, min] of Object.entries(CAPABILITY_MIN_ROLE) as Array<[Capability, MemberRole]>) {
        if (RANK[role] >= RANK[min]) held.add(capability);
    }
    return held;
}

/** What the verifier puts in `AuthInfo.extra`. */
export interface AuthExtra {
    grant: IntrospectionActive["grant"];
    policy: IntrospectionActive["policy"];
    assertion: string;
    assertionExpiresAt: string;
    tokenKind: IntrospectionActive["token_kind"];
    requestId: string;
    clientIp: string | null;
    [key: string]: unknown;
}

/** The verifier's extra fields, or `null` when `authInfo` did not come from it. */
export function authExtra(authInfo: AuthInfo | undefined): AuthExtra | null {
    const extra = authInfo?.extra as Partial<AuthExtra> | undefined;
    if (
        extra === undefined ||
        typeof extra.assertion !== "string" ||
        typeof extra.requestId !== "string" ||
        extra.grant === undefined
    ) {
        return null;
    }
    return extra as AuthExtra;
}

/** The {@link GrantInfo} tools see. */
export function grantInfo(extra: AuthExtra): GrantInfo {
    const grant = extra.grant;
    return {
        id: grant.id,
        kind: grant.kind,
        access: grant.access,
        tenantId: grant.tenant_id,
        shop: { slug: grant.shop_slug, name: grant.shop_name },
        accountId: grant.account_id,
        userId: grant.user_id,
        role: grant.role,
        capabilities: capabilitiesFor(grant.role),
        client: grant.client === null ? null : { id: grant.client.id, name: grant.client.name, verified: grant.client.verified },
        policy: {
            enabled: extra.policy.enabled,
            staffMode: extra.policy.staff_mode,
            mediaImport: extra.policy.media_import,
        },
    };
}
