import type { TransactionClientContract } from "@adonisjs/lucid/types/database";

import type { MemberRole } from "#authz/roles";
import { AiErrors } from "#exceptions/ai_error";
import { revokeGrantInTrx } from "#services/ai/grant_revocation";
import type { GrantAccess } from "#services/ai/grant_types";
import { hashToken, MCP_TOKEN_TTL_SECONDS, mintMcpSecret, mintPersonalToken, personalTokenLastFour } from "#services/ai/tokens";
import { type ReauthPurpose, ReauthService } from "#services/auth/reauth_service";
import { loadAiPolicy } from "#services/oauth/ai_policy_store";
import { decideRequest, usableRequest } from "#services/oauth/authorization_requests";
import { consentRefusal } from "#services/oauth/consent_policy";
import { withResponseParams } from "#services/oauth/redirect_rule";

/**
 * Creating MCP grants on the shop's request transaction (`docs/mcp.md` §4.2 approve, §4.3 personal
 * tokens). Every statement names the tenant, so nothing depends on the GUC alone.
 */

/** At most this many live personal tokens per member per shop (§3.4). */
export const PERSONAL_TOKEN_LIMIT = 10;

export interface ActingMember {
    userId: number;
    accountId: number;
    role: MemberRole;
    /** The `act_` token id the re-auth proof is bound to. */
    accessTokenId: string | null;
}

interface ClientColumns {
    id: number | string;
    client_name: string;
    verified: boolean;
    blocked_at: Date | null;
}

export interface ApprovedAuthorization {
    redirectTo: string;
    grantId: number;
    clientName: string;
    access: GrantAccess;
}

/**
 * Approves a consent (§4.2): re-checks the request, the policy, the role and the requested access,
 * consumes the purpose-bound re-auth for read-write on an unverified app, supersedes the member's
 * live connection of the same app, creates the grant and the 60-second `mac_` code, and marks the
 * request approved.
 */
export async function approveAuthorization(input: {
    trx: TransactionClientContract;
    tenantId: number;
    issuer: string;
    member: ActingMember;
    requestId: string;
    access: GrantAccess;
    reauthToken: string | null;
}): Promise<ApprovedAuthorization> {
    const { trx, tenantId, member, access } = input;
    const request = await usableRequest(input.requestId, { client: trx, forUpdate: true });
    const client = (await trx
        .from("oauth_clients")
        .where("id", request.clientId)
        .select("id", "client_name", "verified", "blocked_at")
        .first()) as ClientColumns | null;
    if (!client || client.blocked_at !== null) throw AiErrors.oauthRequestNotFound();

    const policy = await loadAiPolicy(trx, tenantId);
    const subject = { policy, role: member.role, verified: client.verified === true, requested: request.requestedAccess };
    const refusal = consentRefusal(subject, access);
    if (refusal) throw refusal;
    if (!subject.verified && access === "read_write") {
        await ReauthService.consume(
            input.reauthToken,
            member.accountId,
            member.accessTokenId,
            `ai.consent:${request.publicId}` as ReauthPurpose,
        );
    }

    const live = (await trx
        .from("oauth_grants")
        .where("tenant_id", tenantId)
        .where("account_id", member.accountId)
        .where("client_id", String(client.id))
        .where("kind", "oauth")
        .whereNull("revoked_at")
        .select("id")) as Array<{ id: number | string }>;
    for (const row of live) await revokeGrantInTrx(trx, tenantId, row.id, "superseded", member.userId);

    const [grant] = (await trx
        .table("oauth_grants")
        .insert({
            tenant_id: tenantId,
            account_id: member.accountId,
            user_id: member.userId,
            kind: "oauth",
            client_id: client.id,
            access,
            name: client.client_name.slice(0, 120),
        })
        .returning("id")) as Array<{ id: number | string }>;
    const grantId = Number(grant!.id);

    const code = mintMcpSecret("mac_");
    await trx.table("oauth_authorization_codes").insert({
        tenant_id: tenantId,
        grant_id: grantId,
        request_id: request.id,
        code_hash: hashToken(code),
        redirect_uri: request.redirectUri,
        code_challenge: request.codeChallenge,
        client_id: client.id,
        resource: request.resource,
        expires_at: new Date(Date.now() + MCP_TOKEN_TTL_SECONDS.authorizationCode * 1000),
    });
    if (!(await decideRequest(trx, request.id, { decision: "approved", accountId: member.accountId, tenantId }))) {
        throw AiErrors.oauthRequestUsed();
    }
    return {
        redirectTo: withResponseParams(request.redirectUri, { code, state: request.state, iss: input.issuer }),
        grantId,
        clientName: client.client_name,
        access,
    };
}

export interface CreatedPersonalToken {
    grantId: number;
    token: string;
}

/**
 * Creates a personal access token (§4.3): the same policy and staff-mode checks as a consent to a
 * verified app, the purpose-bound re-auth (`ai.token`), at most {@link PERSONAL_TOKEN_LIMIT} live per
 * member per shop (counted under a per-member advisory lock).
 */
export async function createPersonalToken(input: {
    trx: TransactionClientContract;
    tenantId: number;
    member: ActingMember;
    name: string;
    access: GrantAccess;
    expiresInDays: number | null;
    reauthToken: string;
}): Promise<CreatedPersonalToken> {
    const { trx, tenantId, member, access } = input;
    const policy = await loadAiPolicy(trx, tenantId);
    const refusal = consentRefusal({ policy, role: member.role, verified: true, requested: access }, access);
    if (refusal) throw refusal;
    await trx.rawQuery("SELECT pg_advisory_xact_lock(hashtext(?))", [`ai_personal_tokens:${tenantId}:${member.userId}`]);
    const live = (await trx
        .from("oauth_grants as g")
        .join("mcp_personal_tokens as p", "p.grant_id", "g.id")
        .where("g.tenant_id", tenantId)
        .where("p.tenant_id", tenantId)
        .where("g.user_id", member.userId)
        .where("g.kind", "personal")
        .whereNull("g.revoked_at")
        .where((q) => q.whereNull("p.expires_at").orWhere("p.expires_at", ">", new Date()))
        .count("* as n")
        .first()) as { n: number | string } | null;
    if (Number(live?.n ?? 0) >= PERSONAL_TOKEN_LIMIT) throw AiErrors.tokenLimit(PERSONAL_TOKEN_LIMIT);
    /** The proof is spent only once the token can actually be created, so a refusal above keeps it. */
    await ReauthService.consume(input.reauthToken, member.accountId, member.accessTokenId, "ai.token");

    const [grant] = (await trx
        .table("oauth_grants")
        .insert({
            tenant_id: tenantId,
            account_id: member.accountId,
            user_id: member.userId,
            kind: "personal",
            client_id: null,
            access,
            name: input.name,
        })
        .returning("id")) as Array<{ id: number | string }>;
    const grantId = Number(grant!.id);
    const token = mintPersonalToken();
    await trx.table("mcp_personal_tokens").insert({
        tenant_id: tenantId,
        grant_id: grantId,
        token_hash: hashToken(token),
        last_four: personalTokenLastFour(token),
        expires_at: input.expiresInDays === null ? null : new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000),
    });
    return { grantId, token };
}
