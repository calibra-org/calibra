import db from "@adonisjs/lucid/services/db";
import type { QueryClientContract } from "@adonisjs/lucid/types/database";

import { AiErrors } from "#exceptions/ai_error";
import type { GrantAccess } from "#services/ai/grant_types";
import { looksLikeHandle, MCP_TOKEN_TTL_SECONDS, mintHandle } from "#services/ai/tokens";
import { ipBucket } from "#services/net/ip_bucket";

/**
 * Pending authorization requests (`mar_…`, `docs/mcp.md` §3.4 `oauth_authorization_requests`,
 * §4.1.2, §4.2). Global table: written on `postgres_admin` by `/oauth/authorize` and the consent
 * read/deny; the approve endpoint (a tenant request) may select it and update only the decision
 * columns.
 */

/** Open-request caps (§7.5): per IP (/64) and across the platform. */
export const OPEN_REQUEST_CAPS = { perIp: 20, global: 5000 } as const;

export interface AuthorizationRequestRow {
    id: number;
    publicId: string;
    clientId: number;
    redirectUri: string;
    state: string | null;
    codeChallenge: string;
    requestedAccess: GrantAccess;
    resource: string;
    createdAt: Date;
    expiresAt: Date;
    consumedAt: Date | null;
}

interface DbRow {
    id: number | string;
    public_id: string;
    client_id: number | string;
    redirect_uri: string;
    state: string | null;
    code_challenge: string;
    requested_access: string;
    resource: string;
    created_at: Date;
    expires_at: Date;
    consumed_at: Date | null;
}

function toRow(row: DbRow): AuthorizationRequestRow {
    return {
        id: Number(row.id),
        publicId: row.public_id,
        clientId: Number(row.client_id),
        redirectUri: row.redirect_uri,
        state: row.state,
        codeChallenge: row.code_challenge,
        requestedAccess: row.requested_access === "read_write" ? "read_write" : "read",
        resource: row.resource,
        createdAt: row.created_at,
        expiresAt: row.expires_at,
        consumedAt: row.consumed_at,
    };
}

function admin() {
    return db.connection("postgres_admin");
}

function inet(ip: string | null): string | null {
    return ip && /^[0-9a-fA-F:.]+$/.test(ip) ? ip : null;
}

/** Whether a new request from `ip` would pass the open-request caps. */
export async function withinOpenRequestCaps(ip: string | null): Promise<boolean> {
    const now = new Date();
    const total = (await admin()
        .from("oauth_authorization_requests")
        .whereNull("consumed_at")
        .where("expires_at", ">", now)
        .count("* as n")
        .first()) as { n: number | string } | null;
    if (Number(total?.n ?? 0) >= OPEN_REQUEST_CAPS.global) return false;
    const address = inet(ip);
    if (address === null) return true;
    const bucket = ipBucket(address);
    const mine = (await admin()
        .from("oauth_authorization_requests")
        .whereNull("consumed_at")
        .where("expires_at", ">", now)
        .whereRaw("ip <<= ?::inet", [bucket])
        .count("* as n")
        .first()) as { n: number | string } | null;
    return Number(mine?.n ?? 0) < OPEN_REQUEST_CAPS.perIp;
}

/** Stores a new request (10 minutes) and answers its `mar_` handle. */
export async function createAuthorizationRequest(input: {
    clientId: number;
    redirectUri: string;
    state: string | null;
    codeChallenge: string;
    requestedAccess: GrantAccess;
    resource: string;
    ip: string | null;
}): Promise<string> {
    const publicId = mintHandle("mar_");
    await admin()
        .table("oauth_authorization_requests")
        .insert({
            public_id: publicId,
            client_id: input.clientId,
            redirect_uri: input.redirectUri,
            state: input.state,
            code_challenge: input.codeChallenge,
            requested_access: input.requestedAccess,
            resource: input.resource,
            ip: inet(input.ip),
            expires_at: new Date(Date.now() + MCP_TOKEN_TTL_SECONDS.authorizationRequest * 1000),
        });
    return publicId;
}

/**
 * The request behind `publicId`, checked usable: 404 `E_OAUTH_REQUEST_NOT_FOUND`, 409
 * `E_OAUTH_REQUEST_USED`, 410 `E_OAUTH_REQUEST_EXPIRED`. `forUpdate` locks it (the approve endpoint,
 * on its request transaction).
 */
export async function usableRequest(
    publicId: unknown,
    options: { client?: QueryClientContract; forUpdate?: boolean } = {},
): Promise<AuthorizationRequestRow> {
    if (!looksLikeHandle(publicId, "mar_")) throw AiErrors.oauthRequestNotFound();
    const query = (options.client ?? admin()).from("oauth_authorization_requests").where("public_id", publicId);
    if (options.forUpdate) query.forUpdate();
    const row = (await query.first()) as DbRow | null;
    if (!row) throw AiErrors.oauthRequestNotFound();
    if (row.consumed_at !== null) throw AiErrors.oauthRequestUsed();
    if (row.expires_at.getTime() <= Date.now()) throw AiErrors.oauthRequestExpired();
    return toRow(row);
}

/** Marks a request decided; `false` when another decision won the race. */
export async function decideRequest(
    client: QueryClientContract,
    requestId: number,
    decision: { decision: "approved" | "denied"; accountId: number; tenantId: number | null },
): Promise<boolean> {
    const updated = await client
        .from("oauth_authorization_requests")
        .where("id", requestId)
        .whereNull("consumed_at")
        .update({
            consumed_at: new Date(),
            decision: decision.decision,
            account_id: decision.accountId,
            tenant_id: decision.tenantId,
        });
    const count = Array.isArray(updated) ? updated.length : Number(updated);
    return count > 0;
}
