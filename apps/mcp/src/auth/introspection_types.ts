/**
 * The introspection contract with the API (`docs/mcp.md` §4.8), mirrored from
 * `apps/api/app/services/ai/introspection_types.ts`; change both together. `POST
 * <MCP_API_BASE_URL>/internal/mcp/introspect` with `X-Raayti-Mcp-Service`, never cached.
 */

export type MemberRole = "owner" | "admin" | "staff";
export type GrantAccess = "read" | "read_write";
export type GrantKind = "oauth" | "personal";
export type StaffMode = "off" | "read" | "read_write";

export interface IntrospectionRequest {
    token: string;
    /** The UUID (v7) generated for this MCP HTTP request; the assertion is bound to it. */
    request_id: string;
}

export interface IntrospectionGrant {
    id: number;
    kind: GrantKind;
    /** Effective access (staff mode applied). */
    access: GrantAccess;
    tenant_id: number;
    shop_slug: string;
    shop_name: string;
    account_id: number;
    user_id: number;
    role: MemberRole;
    client: { id: number; name: string; redirect_host: string; verified: boolean } | null;
}

export interface IntrospectionActive {
    active: true;
    token_kind: "access" | "personal";
    expires_at: string | null;
    scopes: Array<"shop:read" | "shop:write">;
    resource: string;
    grant: IntrospectionGrant;
    policy: { enabled: boolean; staff_mode: StaffMode; media_import: boolean };
    /** `mga_…`, sent as `Authorization: Bearer` on every admin call of this MCP request. */
    assertion: string;
    assertion_expires_at: string;
}

export interface IntrospectionInactive {
    active: false;
}

export type IntrospectionResponse = IntrospectionActive | IntrospectionInactive;

/** Headers of a grant request (`docs/mcp.md` §4.9.1), mirrored from the API's `MCP_HEADERS`. */
export const MCP_HEADERS = {
    service: "X-Raayti-Mcp-Service",
    tenant: "X-Raayti-Tenant",
    tool: "X-Raayti-Mcp-Tool",
    request: "X-Raayti-Mcp-Request",
    plan: "X-Raayti-Mcp-Plan",
    op: "X-Raayti-Mcp-Op",
    idempotencyKey: "Idempotency-Key",
    idempotencyReplay: "Idempotency-Replay",
} as const;
