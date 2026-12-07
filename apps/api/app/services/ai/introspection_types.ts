import type { MemberRole } from "#authz/roles";
import type { GrantAccess, GrantKind, StaffMode } from "#services/ai/grant_types";

/**
 * The introspection contract between `apps/mcp` and the API (`docs/mcp.md` §4.8):
 * `POST /internal/mcp/introspect`, behind `internalNetwork` + the service secret, tenant-less, never
 * cached. `apps/mcp/src/auth/introspection_types.ts` mirrors these shapes; change both together.
 */

/** Request body. `request_id` is the UUID (v7) `apps/mcp` generated for this MCP HTTP request. */
export interface IntrospectionRequest {
    token: string;
    request_id: string;
}

/** Why a token introspected inactive (the `reason` label of `raayti_mcp_introspection_total`). */
export const INTROSPECTION_INACTIVE_REASONS = [
    "malformed",
    "bad_checksum",
    "unknown",
    "expired",
    "token_revoked",
    "grant_revoked",
    "idle_expired",
    "client_blocked",
    "account_deactivated",
    "not_member",
    "shop_inactive",
    "mcp_disabled",
] as const;
export type IntrospectionInactiveReason = (typeof INTROSPECTION_INACTIVE_REASONS)[number];

export interface IntrospectionInactive {
    active: false;
}

export interface IntrospectionGrant {
    id: number;
    kind: GrantKind;
    /** Effective access: a staff member under `staff_mode: "read"` gets `read`. */
    access: GrantAccess;
    tenant_id: number;
    shop_slug: string;
    shop_name: string;
    account_id: number;
    user_id: number;
    /** The current membership role. */
    role: MemberRole;
    client: { id: number; name: string; redirect_host: string; verified: boolean } | null;
}

export interface IntrospectionActive {
    active: true;
    token_kind: "access" | "personal";
    /** ISO time; for a personal token without expiry, `null`. */
    expires_at: string | null;
    scopes: Array<"shop:read" | "shop:write">;
    resource: string;
    grant: IntrospectionGrant;
    policy: { enabled: boolean; staff_mode: StaffMode; media_import: boolean };
    /** `mga_…`, 60 s, bound to `request_id` (`#services/ai/assertion`). */
    assertion: string;
    assertion_expires_at: string;
}

export type IntrospectionResponse = IntrospectionActive | IntrospectionInactive;
