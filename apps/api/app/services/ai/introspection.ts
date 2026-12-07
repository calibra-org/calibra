import { errors as limiterErrors } from "@adonisjs/limiter";
import limiter from "@adonisjs/limiter/services/main";
import db from "@adonisjs/lucid/services/db";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";

import { isMemberRole, MEMBER_ROLES, type MemberRole } from "#authz/roles";
import { assertionPayload, signAssertion } from "#services/ai/assertion";
import { revokeGrantInTrx } from "#services/ai/grant_revocation";
import type { GrantAccess, GrantKind, GrantRevokeReason, GrantTokenKind } from "#services/ai/grant_types";
import type { IntrospectionActive, IntrospectionInactiveReason, IntrospectionResponse } from "#services/ai/introspection_types";
import { mcpAssertionKey, mcpEnabled, mcpResource } from "#services/ai/mcp_config";
import { recordIntrospection } from "#services/ai/mcp_metrics";
import { effectiveGrantAccess, loadAiPolicy } from "#services/ai/policy_defaults";
import { recordSecurityEvent } from "#services/ai/security_events";
import {
    hashToken,
    looksLikeMcpSecret,
    looksLikePersonalToken,
    MCP_GRANT_IDLE_DAYS,
    MCP_TOKEN_PREFIX,
} from "#services/ai/tokens";
import { ipBucket } from "#services/net/ip_bucket";

/**
 * Token introspection for `apps/mcp` (`docs/mcp.md` §4.8). Tenant-less, on `postgres_admin`, never
 * cached: every MCP request re-reads the token row, the grant, the client, the account, the live
 * membership, the shop and the AI policy, so a revocation takes effect on the next call.
 *
 * Inactive answers carry no detail (`{ active: false }`); the reason only labels
 * `raayti_mcp_introspection_total`. An idle grant and an expired personal token are revoked here as a
 * side effect (with their audit row and bell, through the revocation listener). Lookups of unknown
 * hashes are budgeted per source (/64 for IPv6): past {@link UNKNOWN_PER_MINUTE} a minute the source
 * is reported as an `introspection_rejected` security event (enumeration).
 */

/** Unknown-token lookups per source a minute before it is reported as enumeration. */
export const UNKNOWN_PER_MINUTE = 30;

const INACTIVE = { active: false } as const;

interface TokenRow {
    id: number | string;
    tenant_id: number | string;
    grant_id: number | string;
    expires_at: Date | null;
    revoked_at?: Date | null;
}

interface GrantRow {
    id: number | string;
    tenant_id: number | string;
    account_id: number | string;
    user_id: number | string;
    kind: GrantKind;
    access: GrantAccess;
    client_id: number | string | null;
    name: string;
    last_used_at: Date;
    revoked_at: Date | null;
}

interface ClientRow {
    id: number | string;
    client_id: string;
    client_name: string;
    redirect_uris: unknown;
    verified: boolean;
    blocked_at: Date | null;
}

/** Outcome of one step: a reason to answer inactive, or the value to go on with. */
type Step<T> = { inactive: IntrospectionInactiveReason } | { value: T };

function inactive(reason: IntrospectionInactiveReason): IntrospectionResponse {
    recordIntrospection("inactive", reason);
    return INACTIVE;
}

/** Reports a source that looks up many unknown tokens. Never changes the answer. */
async function noteUnknown(ip: string | null): Promise<void> {
    const key = `mcp_introspect_unknown:${ipBucket(ip ?? "unknown")}`;
    try {
        await limiter.use({ requests: UNKNOWN_PER_MINUTE, duration: "1 minute" }).consume(key);
    } catch (error) {
        if (!(error instanceof limiterErrors.E_TOO_MANY_REQUESTS)) throw error;
        recordSecurityEvent({ event: "introspection_rejected", reason: "enumeration", ip });
    }
}

/** The host of the first redirect URI (the identity shown for an unverified client), else of the client id. */
function redirectHost(client: ClientRow): string {
    const list = typeof client.redirect_uris === "string" ? (JSON.parse(client.redirect_uris) as unknown) : client.redirect_uris;
    const candidates = [...(Array.isArray(list) ? list : []), client.client_id];
    for (const candidate of candidates) {
        if (typeof candidate !== "string") continue;
        try {
            return new URL(candidate).hostname;
        } catch {
            continue;
        }
    }
    return "";
}

/** Finds the token row behind `raw` (access or personal), or why there is none. */
async function findToken(admin: TransactionClientContract, raw: string): Promise<Step<{ kind: GrantTokenKind; row: TokenRow }>> {
    const isAccessToken: boolean = looksLikeMcpSecret(raw, "mat_");
    if (isAccessToken) {
        const row = (await admin
            .from("oauth_access_tokens")
            .where("token_hash", hashToken(raw))
            .select("id", "tenant_id", "grant_id", "expires_at", "revoked_at")
            .first()) as TokenRow | null;
        return row ? { value: { kind: "access", row } } : { inactive: "unknown" };
    }
    if (raw.startsWith(MCP_TOKEN_PREFIX.personalToken)) {
        if (!looksLikePersonalToken(raw)) return { inactive: "bad_checksum" };
        const row = (await admin
            .from("mcp_personal_tokens")
            .where("token_hash", hashToken(raw))
            .select("id", "tenant_id", "grant_id", "expires_at")
            .first()) as TokenRow | null;
        return row ? { value: { kind: "personal", row } } : { inactive: "unknown" };
    }
    return { inactive: "malformed" };
}

/** Revokes a grant from introspection (idle, expired personal token), with its side effects. */
async function revokeHere(admin: TransactionClientContract, grant: GrantRow, reason: GrantRevokeReason): Promise<void> {
    await revokeGrantInTrx(admin, Number(grant.tenant_id), Number(grant.id), reason);
}

/**
 * Introspects `raw` for MCP request `requestId`. `ip` is the calling service's peer (enumeration
 * accounting only).
 */
export async function introspect(raw: string, requestId: string, ip: string | null): Promise<IntrospectionResponse> {
    const key = mcpAssertionKey();
    const resource = mcpResource();
    if (!mcpEnabled() || key === null || resource === null) return inactive("mcp_disabled");

    return db.connection("postgres_admin").transaction(async (admin) => {
        const found = await findToken(admin, raw);
        if ("inactive" in found) {
            if (found.inactive === "unknown") await noteUnknown(ip);
            return inactive(found.inactive);
        }
        const { kind, row: token } = found.value;
        const now = Date.now();
        const tenantId = String(token.tenant_id);

        const grant = (await admin
            .from("oauth_grants")
            .where("id", String(token.grant_id))
            .where("tenant_id", tenantId)
            .select(
                "id",
                "tenant_id",
                "account_id",
                "user_id",
                "kind",
                "access",
                "client_id",
                "name",
                "last_used_at",
                "revoked_at",
            )
            .first()) as GrantRow | null;
        if (!grant || grant.revoked_at) return inactive("grant_revoked");
        if (token.revoked_at) return inactive("token_revoked");
        if (token.expires_at && new Date(token.expires_at).getTime() <= now) {
            if (kind === "personal") await revokeHere(admin, grant, "token_expired");
            return inactive("expired");
        }
        if (new Date(grant.last_used_at).getTime() < now - MCP_GRANT_IDLE_DAYS * 86_400_000) {
            await revokeHere(admin, grant, "idle_expired");
            return inactive("idle_expired");
        }

        let client: ClientRow | null = null;
        if (grant.client_id !== null) {
            client = (await admin
                .from("oauth_clients")
                .where("id", String(grant.client_id))
                .select("id", "client_id", "client_name", "redirect_uris", "verified", "blocked_at")
                .first()) as ClientRow | null;
            if (!client || client.blocked_at) return inactive("client_blocked");
        }

        const account = (await admin.from("accounts").where("id", String(grant.account_id)).select("deactivated_at").first()) as {
            deactivated_at: Date | null;
        } | null;
        if (!account || account.deactivated_at) return inactive("account_deactivated");

        const membership = (await admin
            .from("users")
            .where("tenant_id", tenantId)
            .where("account_id", String(grant.account_id))
            .whereIn("role", [...MEMBER_ROLES])
            .whereNull("deleted_at")
            .select("id", "role")
            .first()) as { id: number | string; role: string } | null;
        if (!membership || Number(membership.id) !== Number(grant.user_id) || !isMemberRole(membership.role)) {
            return inactive("not_member");
        }
        const role = membership.role as MemberRole;

        const shop = (await admin.from("tenants").where("id", tenantId).select("slug", "name", "status").first()) as {
            slug: string;
            name: string;
            status: string;
        } | null;
        if (!shop || shop.status !== "active") return inactive("shop_inactive");

        const policy = await loadAiPolicy(admin, tenantId);
        const access = effectiveGrantAccess(grant.access, role, policy.staffMode);
        const payload = assertionPayload({
            gid: Number(grant.id),
            tid: Number(grant.tenant_id),
            aid: Number(grant.account_id),
            uid: Number(grant.user_id),
            cid: grant.client_id === null ? null : Number(grant.client_id),
            tk: kind,
            tok: Number(token.id),
            rid: requestId,
        });
        recordIntrospection("active");
        const answer: IntrospectionActive = {
            active: true,
            token_kind: kind,
            expires_at: token.expires_at ? new Date(token.expires_at).toISOString() : null,
            scopes: access === "read_write" ? ["shop:read", "shop:write"] : ["shop:read"],
            resource,
            grant: {
                id: Number(grant.id),
                kind: grant.kind,
                access,
                tenant_id: Number(grant.tenant_id),
                shop_slug: shop.slug,
                shop_name: shop.name,
                account_id: Number(grant.account_id),
                user_id: Number(grant.user_id),
                role,
                client:
                    client === null
                        ? null
                        : {
                              id: Number(client.id),
                              name: client.client_name,
                              redirect_host: redirectHost(client),
                              verified: client.verified,
                          },
            },
            policy: { enabled: policy.enabled, staff_mode: policy.staffMode, media_import: policy.mediaImportHosts.length > 0 },
            assertion: signAssertion(key, payload),
            assertion_expires_at: new Date(payload.exp * 1000).toISOString(),
        };
        return answer;
    });
}
