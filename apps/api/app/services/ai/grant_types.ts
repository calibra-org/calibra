import type { MemberRole } from "#authz/roles";
import type { AiBudgetMetric, AiBudgetOverrides } from "#services/ai/policy_defaults";

/**
 * Shared vocabulary of MCP grants (`docs/mcp.md` §3.4, §3.5, §4.8). The CHECK constraints of
 * `oauth_grants` mirror these lists; change both together.
 */

/** What a connection may do: read only, or read and write (always capped by the member's role). */
export const GRANT_ACCESS = ["read", "read_write"] as const;
export type GrantAccess = (typeof GRANT_ACCESS)[number];

/** An OAuth consent, or a personal access token. */
export const GRANT_KINDS = ["oauth", "personal"] as const;
export type GrantKind = (typeof GRANT_KINDS)[number];

/** Why a grant stopped working (`oauth_grants.revoke_reason`, §3.5). */
export const GRANT_REVOKE_REASONS = [
    "user_revoked",
    "admin_revoked",
    "owner_revoked_all",
    "member_removed",
    "member_left",
    "role_changed",
    "account_deactivated",
    "password_changed",
    "idle_expired",
    "token_expired",
    "refresh_reuse",
    "code_reuse",
    "superseded",
    "client_revoked",
    "client_blocked",
    "shop_closed",
] as const;
export type GrantRevokeReason = (typeof GRANT_REVOKE_REASONS)[number];

/** How a shop treats AI apps that are not on the verified list (`ai_policies.unverified_clients`). */
export const UNVERIFIED_CLIENT_MODES = ["off", "owners_admins", "all"] as const;
export type UnverifiedClientMode = (typeof UNVERIFIED_CLIENT_MODES)[number];

/** The owner's cap on staff connections (`ai_policies.staff_mode`). */
export const STAFF_MODES = ["off", "read", "read_write"] as const;
export type StaffMode = (typeof STAFF_MODES)[number];

/** `tk` of an assertion: which token row backs the call. */
export type GrantTokenKind = "access" | "personal";

/** The grant a request acts as, as the guard resolved it on the request transaction. */
export interface GrantInfo {
    id: number;
    kind: GrantKind;
    /** The access stored on the grant (consent choice or token setting). */
    access: GrantAccess;
    tenantId: number;
    accountId: number;
    /** The membership id at grant time; the guard requires the live membership to have this id. */
    userId: number;
    /** The member's current role (re-read on every call). */
    role: MemberRole;
    clientId: number | null;
    clientName: string | null;
    tokenKind: GrantTokenKind;
    tokenId: number;
}

/** The shop's AI policy as the guard read it (defaults when the shop has no row). */
export interface GrantPolicySnapshot {
    enabled: boolean;
    staffMode: StaffMode;
    selfApprove: boolean;
    unverifiedClients: UnverifiedClientMode;
    mediaImportHosts: readonly string[];
    /** The owner's budget overrides (`null` = the code defaults). */
    budgets: AiBudgetOverrides | null;
}

/** The plan operation a request applies (`X-Raayti-Mcp-Plan` + `X-Raayti-Mcp-Op`). */
export interface GrantPlanRef {
    publicId: string;
    op: number;
}

/**
 * `ctx.mcp`: set by the staff guard's `mga_` branch on every grant request (`docs/mcp.md` §4.9.2) and
 * read by the member gate, `enforceMcpPolicy`, `recordAudit` and the controllers. Undefined on every
 * dashboard request.
 */
export interface McpRequestContext {
    grant: GrantInfo;
    /** The grant's access after the staff-mode cap (a staff member under `read` gets `read`). */
    effectiveAccess: GrantAccess;
    clientId: number | null;
    clientName: string | null;
    /** `X-Raayti-Mcp-Tool`. */
    tool: string;
    /** `X-Raayti-Mcp-Request`, equal to the assertion's `rid`. */
    requestId: string;
    plan: GrantPlanRef | null;
    policy: GrantPolicySnapshot;
    /** Set by the member gate once `enforceMcpPolicy` has run for this request. */
    policyEnforced?: boolean;
    /** `sha256` of the request's method, path and canonical body (`payload.mcp.args_sha256` of audit rows). */
    argsSha256?: string;
    /** `mcp_plans.id` of the plan operation this request consumed, once consumed. */
    planRowId?: number | null;
    /** The consumed plan's tier and approval reason (an approved over-budget plan lifts its budgets). */
    planTier?: 2 | 3 | null;
    planApprovalReason?: string | null;
    /** The budgets the approver saw the consumed tier-3 plan go over (approvable `rendered.budgets`). */
    planApprovedMetrics?: readonly AiBudgetMetric[];
}

declare module "@adonisjs/core/http" {
    interface HttpContext {
        mcp?: McpRequestContext;
    }
}
