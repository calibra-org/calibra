import db from "@adonisjs/lucid/services/db";

import type Account from "#models/account";
import { AccountDirectory } from "#services/accounts/account_directory";
import type { GrantAccess } from "#services/ai/grant_types";
import { loadAiPolicies } from "#services/oauth/ai_policy_store";
import type { AuthorizationRequestRow } from "#services/oauth/authorization_requests";
import type { OAuthClientRow } from "#services/oauth/client_registry";
import { maxConsentAccess, reauthForReadWrite } from "#services/oauth/consent_policy";
import { isLoopbackRedirect, redirectHost } from "#services/oauth/redirect_rule";

/**
 * The consent page's data (`docs/mcp.md` §4.1.6 "Consent presentation", §4.2): computed by the API,
 * only rendered by the dashboard. Tenant-less, on `postgres_admin`.
 */

/** A client first seen less than this long ago carries the `new_client` warning. */
const NEW_CLIENT_MS = 24 * 60 * 60 * 1000;

export type ConsentWarning = "unverified_client" | "loopback_only" | "new_client";

/** The warnings an unverified app carries; a verified one carries none. */
export function consentWarnings(client: OAuthClientRow, redirectUri: string, now = Date.now()): ConsentWarning[] {
    if (client.verified) return [];
    const out: ConsentWarning[] = ["unverified_client"];
    if (isLoopbackRedirect(redirectUri)) out.push("loopback_only");
    if (now - client.createdAt.getTime() < NEW_CLIENT_MS) out.push("new_client");
    return out;
}

export interface ConsentShop {
    slug: string;
    name: string;
    role: string;
    ai_enabled: boolean;
    max_access: "none" | GrantAccess;
    reauth_for_read_write: boolean;
    existing_connection: boolean;
}

/** The `OAuthConsentRequest` payload of `GET /staff/oauth/requests/:public_id`. */
export async function consentView(account: Account, request: AuthorizationRequestRow, client: OAuthClientRow) {
    const memberships = (await AccountDirectory.memberships(account.id)).filter((m) => m.shop.status === "active");
    const tenantIds = memberships.map((m) => m.shop.id);
    const admin = db.connection("postgres_admin");
    const policies = await loadAiPolicies(admin, tenantIds);
    const existing = tenantIds.length
        ? ((await admin
              .from("oauth_grants")
              .whereIn("tenant_id", tenantIds.map(String))
              .where("account_id", String(account.id))
              .where("client_id", client.id)
              .where("kind", "oauth")
              .whereNull("revoked_at")
              .select("tenant_id")) as Array<{ tenant_id: number | string }>)
        : [];
    const connected = new Set(existing.map((row) => Number(row.tenant_id)));

    const shops: ConsentShop[] = memberships.map((m) => {
        const policy = policies.get(m.shop.id)!;
        const subject = { policy, role: m.role, verified: client.verified, requested: request.requestedAccess };
        return {
            slug: m.shop.slug,
            name: m.shop.name,
            role: m.role,
            ai_enabled: policy.enabled,
            max_access: maxConsentAccess(subject),
            reauth_for_read_write: reauthForReadWrite(subject),
            existing_connection: connected.has(m.shop.id),
        };
    });

    return {
        id: request.publicId,
        expires_at: request.expiresAt.toISOString(),
        client: {
            name: client.clientName,
            verified: client.verified,
            kind: client.kind,
            redirect_host: redirectHost(request.redirectUri),
            logo_uri: client.verified ? client.logoUri : null,
            warnings: consentWarnings(client, request.redirectUri),
        },
        requested_access: request.requestedAccess,
        shops,
    };
}
