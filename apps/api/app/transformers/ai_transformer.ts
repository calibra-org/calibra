import { type MemberRole, MEMBER_ROLES } from "#authz/roles";
import type { GrantAccess, GrantKind } from "#services/ai/grant_types";
import { MCP_GRANT_IDLE_DAYS } from "#services/ai/tokens";
import { AI_BUDGET_DEFAULTS, budgetLimitsFor } from "#services/ai/policy_defaults";
import type { StoredAiPolicy } from "#services/oauth/ai_policy_store";

/**
 * Response shapes of the dashboard's AI endpoints (`docs/mcp.md` §4.3, §4.4): `AiConnection` and
 * `AiPolicy` in the admin OpenAPI document.
 */

function iso(value: Date | string | null | undefined): string | null {
    if (value === null || value === undefined) return null;
    return (value instanceof Date ? value : new Date(value)).toISOString();
}

/** One grant with what the connection list needs, as loaded by `#services/oauth/connections`. */
export interface AiConnectionSource {
    id: number;
    kind: GrantKind;
    name: string;
    access: GrantAccess;
    userId: number;
    memberName: string | null;
    createdAt: Date;
    lastUsedAt: Date;
    revokedAt: Date | null;
    revokeReason: string | null;
    client: { name: string; redirectHost: string; verified: boolean } | null;
    personal: { lastFour: string; expiresAt: Date | null } | null;
}

/** `AiConnection`. */
export function aiConnectionObject(source: AiConnectionSource) {
    return {
        id: source.id,
        kind: source.kind,
        name: source.name,
        client: source.client
            ? { name: source.client.name, redirect_host: source.client.redirectHost, verified: source.client.verified }
            : null,
        access: source.access,
        member: { id: source.userId, name: source.memberName },
        created_at: iso(source.createdAt)!,
        last_used_at: iso(source.lastUsedAt)!,
        idle_expires_at: new Date(source.lastUsedAt.getTime() + MCP_GRANT_IDLE_DAYS * 24 * 60 * 60 * 1000).toISOString(),
        expires_at: iso(source.personal?.expiresAt ?? null),
        last_four: source.personal?.lastFour ?? null,
        revoked_at: iso(source.revokedAt),
        revoke_reason: source.revokeReason,
    };
}

/** `AiPolicy`: the stored values, the effective budgets per role, and the code defaults. */
export function aiPolicyObject(policy: StoredAiPolicy, updatedBy: { id: number; name: string | null } | null) {
    const budgets = Object.fromEntries(MEMBER_ROLES.map((role) => [role, budgetLimitsFor(role, policy.budgets)])) as Record<
        MemberRole,
        ReturnType<typeof budgetLimitsFor>
    >;
    return {
        enabled: policy.enabled,
        staff_mode: policy.staffMode,
        self_approve: policy.selfApprove,
        unverified_clients: policy.unverifiedClients,
        media_import_hosts: [...policy.mediaImportHosts],
        budgets,
        defaults: AI_BUDGET_DEFAULTS,
        updated_at: iso(policy.updatedAt),
        updated_by: updatedBy,
    };
}
