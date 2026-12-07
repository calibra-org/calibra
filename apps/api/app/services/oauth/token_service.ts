import db from "@adonisjs/lucid/services/db";
import type { QueryClientContract, TransactionClientContract } from "@adonisjs/lucid/types/database";
import { createHash, timingSafeEqual } from "node:crypto";

import { revokeGrantInTrx } from "#services/ai/grant_revocation";
import type { GrantAccess } from "#services/ai/grant_types";
import { hashToken, looksLikeMcpSecret, MCP_GRANT_IDLE_DAYS, MCP_TOKEN_TTL_SECONDS, mintMcpSecret } from "#services/ai/tokens";
import { sha256 } from "#services/composer/tokens";
import { ipBucket } from "#services/net/ip_bucket";
import { scopeFor } from "#services/oauth/consent_policy";
import { OAuthErrors } from "#services/oauth/oauth_error";
import { notifyGraceReuse } from "#services/oauth/oauth_notifications";
import { recordSecurityEvent } from "#services/oauth/security_log";

/**
 * The token endpoint's work (`docs/mcp.md` §4.1.3, §4.1.5): exchanging a `mac_` code (atomic
 * consume, PKCE `S256`), rotating a `mrt_` refresh token (30-second grace, reuse detection) and the
 * RFC 7009 revocation. Tenant-less: every statement runs on `postgres_admin` with an explicit id,
 * hash or `tenant_id` filter, and every row it inserts names its tenant.
 */

/** A rotated refresh token presented again within this window is a race, not theft (§4.1.3). */
export const REFRESH_GRACE_SECONDS = 30;

export interface TokenPair {
    access_token: string;
    token_type: "Bearer";
    expires_in: number;
    refresh_token: string;
    scope: string;
}

export interface CallerInfo {
    ip: string | null;
    userAgent: string | null;
}

interface GrantRow {
    id: number | string;
    tenant_id: number | string;
    account_id: number | string;
    user_id: number | string;
    client_id: number | string | null;
    access: string;
    name: string;
    last_used_at: Date;
    revoked_at: Date | null;
}

function admin() {
    return db.connection("postgres_admin");
}

/** `BASE64URL(SHA256(verifier))` (RFC 7636 §4.6). */
export function pkceChallenge(verifier: string): string {
    return createHash("sha256").update(verifier, "ascii").digest("base64url");
}

/** RFC 7636 §4.1: 43–128 characters of `[A-Za-z0-9-._~]`. */
export const PKCE_PATTERN = /^[A-Za-z0-9\-._~]{43,128}$/;

function sameString(a: string, b: string): boolean {
    const left = Buffer.from(a);
    const right = Buffer.from(b);
    return left.length === right.length && timingSafeEqual(left, right);
}

function idleCutoff(): Date {
    return new Date(Date.now() - MCP_GRANT_IDLE_DAYS * 24 * 60 * 60 * 1000);
}

/** Whether the grant's shop is live, its client (if any) not blocked, and the grant not revoked. */
async function grantUsable(client: QueryClientContract, grant: GrantRow): Promise<boolean> {
    if (grant.revoked_at !== null) return false;
    const tenant = (await client
        .from("tenants")
        .where("id", String(grant.tenant_id))
        .whereNull("deleted_at")
        .select("status")
        .first()) as { status: string } | null;
    if (tenant?.status !== "active") return false;
    if (grant.client_id !== null) {
        const row = (await client.from("oauth_clients").where("id", String(grant.client_id)).select("blocked_at").first()) as {
            blocked_at: Date | null;
        } | null;
        if (!row || row.blocked_at !== null) return false;
    }
    return true;
}

/** Mints an access token (and, with `refreshParentId` defined, a refresh token) for `grant`. */
async function mintPair(trx: TransactionClientContract, grant: GrantRow, refreshParentId: number | null): Promise<TokenPair> {
    const refresh = mintMcpSecret("mrt_");
    const access = mintMcpSecret("mat_");
    const [refreshRow] = (await trx
        .table("oauth_refresh_tokens")
        .insert({
            tenant_id: grant.tenant_id,
            grant_id: grant.id,
            token_hash: hashToken(refresh),
            parent_id: refreshParentId,
        })
        .returning("id")) as Array<{ id: number | string }>;
    await trx.table("oauth_access_tokens").insert({
        tenant_id: grant.tenant_id,
        grant_id: grant.id,
        refresh_token_id: refreshRow!.id,
        token_hash: hashToken(access),
        expires_at: new Date(Date.now() + MCP_TOKEN_TTL_SECONDS.accessToken * 1000),
    });
    return {
        access_token: access,
        token_type: "Bearer",
        expires_in: MCP_TOKEN_TTL_SECONDS.accessToken,
        refresh_token: refresh,
        scope: scopeFor(grant.access as GrantAccess),
    };
}

/**
 * Runs `work` in a `postgres_admin` transaction that commits even when the answer is an OAuth error
 * (a reuse revocation must stick), then throws that error.
 */
async function committed<T>(work: (trx: TransactionClientContract) => Promise<T | Error>): Promise<T> {
    const result = await admin().transaction(work);
    if (result instanceof Error) throw result;
    return result;
}

export interface CodeExchangeInput {
    code: string;
    redirectUri: string;
    clientId: string;
    codeVerifier: string;
    resource: string | null;
}

/** `grant_type=authorization_code` (§4.1.3). */
export async function exchangeCode(input: CodeExchangeInput, caller: CallerInfo): Promise<TokenPair> {
    if (!looksLikeMcpSecret(input.code, "mac_")) throw OAuthErrors.invalidGrant();
    const hash = hashToken(input.code);
    return committed<TokenPair>(async (trx) => {
        const consumed = await trx.rawQuery(
            `UPDATE oauth_authorization_codes SET consumed_at = now()
              WHERE code_hash = ? AND consumed_at IS NULL AND expires_at > now()
              RETURNING id, tenant_id, grant_id, redirect_uri, code_challenge, client_id, resource`,
            [hash],
        );
        const code = (
            consumed.rows as Array<{
                tenant_id: number | string;
                grant_id: number | string;
                redirect_uri: string;
                code_challenge: string;
                client_id: number | string;
                resource: string;
            }>
        )[0];
        if (!code) {
            const spent = (await trx
                .from("oauth_authorization_codes")
                .where("code_hash", hash)
                .whereNotNull("consumed_at")
                .select("tenant_id", "grant_id", "client_id")
                .first()) as { tenant_id: number | string; grant_id: number | string; client_id: number | string } | null;
            if (spent) {
                await revokeGrantInTrx(trx, spent.tenant_id, spent.grant_id, "code_reuse");
                recordSecurityEvent({
                    event: "code_reuse",
                    tenantId: Number(spent.tenant_id),
                    grantId: Number(spent.grant_id),
                    clientId: Number(spent.client_id),
                    ip: caller.ip,
                });
            }
            return OAuthErrors.invalidGrant();
        }
        const client = (await trx.from("oauth_clients").where("client_id", input.clientId).select("id").first()) as {
            id: number | string;
        } | null;
        if (!client || String(client.id) !== String(code.client_id))
            return OAuthErrors.invalidGrant("The code was issued to another client.");
        if (!sameString(input.redirectUri, code.redirect_uri)) return OAuthErrors.invalidGrant("redirect_uri does not match.");
        if (!PKCE_PATTERN.test(input.codeVerifier) || !sameString(pkceChallenge(input.codeVerifier), code.code_challenge)) {
            return OAuthErrors.invalidGrant("The code verifier does not match.");
        }
        if (input.resource !== null && input.resource !== code.resource) return OAuthErrors.invalidTarget();
        const grant = (await trx
            .from("oauth_grants")
            .where("tenant_id", String(code.tenant_id))
            .where("id", String(code.grant_id))
            .first()) as GrantRow | null;
        if (!grant || !(await grantUsable(trx, grant))) return OAuthErrors.invalidGrant();
        await trx.from("oauth_clients").where("id", String(client.id)).update({ last_used_at: new Date() });
        return mintPair(trx, grant, null);
    });
}

export interface RefreshInput {
    refreshToken: string;
    clientId: string;
    resource: string | null;
}

interface RefreshRow {
    id: number | string;
    tenant_id: number | string;
    grant_id: number | string;
    rotated_at: Date | null;
    revoked_at: Date | null;
    rotated_ip: string | null;
    rotated_user_agent_sha256: string | null;
}

/** `grant_type=refresh_token` (§4.1.3): rotation, grace, reuse detection. */
export async function refreshTokens(input: RefreshInput, caller: CallerInfo, expectedResource: string): Promise<TokenPair> {
    if (input.resource !== null && input.resource !== expectedResource) throw OAuthErrors.invalidTarget();
    if (!looksLikeMcpSecret(input.refreshToken, "mrt_")) throw OAuthErrors.invalidGrant();
    const hash = hashToken(input.refreshToken);
    const uaHash = caller.userAgent ? sha256(caller.userAgent) : null;
    const graceAlert: { grant: GrantRow | null } = { grant: null };

    const pair = await committed<TokenPair>(async (trx) => {
        const token = (await trx.from("oauth_refresh_tokens").where("token_hash", hash).forUpdate().first()) as RefreshRow | null;
        if (!token) return OAuthErrors.invalidGrant();
        const grant = (await trx
            .from("oauth_grants")
            .where("tenant_id", String(token.tenant_id))
            .where("id", String(token.grant_id))
            .first()) as GrantRow | null;
        if (!grant || grant.client_id === null) return OAuthErrors.invalidGrant();
        const client = (await trx.from("oauth_clients").where("id", String(grant.client_id)).select("client_id").first()) as {
            client_id: string;
        } | null;
        if (!client || client.client_id !== input.clientId) return OAuthErrors.invalidClient();
        if (grant.revoked_at !== null) return OAuthErrors.invalidGrant();
        if (grant.last_used_at < idleCutoff()) {
            await revokeGrantInTrx(trx, grant.tenant_id, grant.id, "idle_expired");
            return OAuthErrors.invalidGrant();
        }
        if (!(await grantUsable(trx, grant))) return OAuthErrors.invalidGrant();

        if (token.rotated_at !== null) {
            const age = (Date.now() - token.rotated_at.getTime()) / 1000;
            if (age <= REFRESH_GRACE_SECONDS) {
                const newPlace =
                    ipBucket(caller.ip) !== ipBucket(token.rotated_ip) ||
                    (uaHash !== null && token.rotated_user_agent_sha256 !== null && uaHash !== token.rotated_user_agent_sha256);
                if (newPlace) {
                    recordSecurityEvent({
                        event: "refresh_grace_reuse",
                        tenantId: Number(grant.tenant_id),
                        grantId: Number(grant.id),
                        clientId: Number(grant.client_id),
                        accountId: Number(grant.account_id),
                        ip: caller.ip,
                    });
                    graceAlert.grant = grant;
                }
                return OAuthErrors.invalidGrant("The refresh token was already used.");
            }
            await revokeGrantInTrx(trx, grant.tenant_id, grant.id, "refresh_reuse");
            recordSecurityEvent({
                event: "refresh_reuse",
                tenantId: Number(grant.tenant_id),
                grantId: Number(grant.id),
                clientId: Number(grant.client_id),
                accountId: Number(grant.account_id),
                ip: caller.ip,
            });
            return OAuthErrors.invalidGrant("The refresh token was already used.");
        }
        if (token.revoked_at !== null) return OAuthErrors.invalidGrant();

        await trx
            .from("oauth_refresh_tokens")
            .where("id", String(token.id))
            .update({
                rotated_at: new Date(),
                rotated_ip: caller.ip && /^[0-9a-fA-F:.]+$/.test(caller.ip) ? caller.ip : null,
                rotated_user_agent_sha256: uaHash,
            });
        await trx
            .from("oauth_access_tokens")
            .where("tenant_id", String(token.tenant_id))
            .where("refresh_token_id", String(token.id))
            .whereNull("revoked_at")
            .update({ revoked_at: new Date() });
        return mintPair(trx, grant, Number(token.id));
    }).catch(async (error: unknown) => {
        if (graceAlert.grant !== null) await notifyGraceReuse(graceAlert.grant);
        throw error;
    });
    return pair;
}

export interface RevokeInput {
    token: string;
    clientId: string;
}

/**
 * RFC 7009 (§4.1.5): a `mat_` ends that access token, a `mrt_` ends the whole grant
 * (`client_revoked`). A token of another client, an unknown token or another kind is ignored.
 */
export async function revokeToken(input: RevokeInput): Promise<void> {
    const isAccess = looksLikeMcpSecret(input.token, "mat_");
    const isRefresh = looksLikeMcpSecret(input.token, "mrt_");
    if (!isAccess && !isRefresh) return;
    const table = isAccess ? "oauth_access_tokens" : "oauth_refresh_tokens";
    await admin().transaction(async (trx) => {
        const row = (await trx
            .from(`${table} as t`)
            .join("oauth_grants as g", "g.id", "t.grant_id")
            .join("oauth_clients as c", "c.id", "g.client_id")
            .where("t.token_hash", hashToken(input.token))
            .select("t.id", "t.tenant_id", "t.grant_id", "c.client_id")
            .first()) as { id: number | string; tenant_id: number | string; grant_id: number | string; client_id: string } | null;
        if (!row || row.client_id !== input.clientId) return;
        if (isAccess) {
            await trx
                .from("oauth_access_tokens")
                .where("tenant_id", String(row.tenant_id))
                .where("id", String(row.id))
                .whereNull("revoked_at")
                .update({ revoked_at: new Date() });
            return;
        }
        await revokeGrantInTrx(trx, row.tenant_id, row.grant_id, "client_revoked");
    });
}
