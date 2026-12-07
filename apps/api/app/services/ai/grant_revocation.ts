import type { QueryClientContract } from "@adonisjs/lucid/types/database";

import type { GrantRevokeReason } from "#services/ai/grant_types";

type Id = bigint | number | string;

/** A grant a revocation just ended. */
export interface RevokedGrant {
    id: number;
    tenantId: number;
    accountId: number;
    userId: number;
    clientId: number | null;
}

/**
 * Runs after a revocation, on the same client: the security event, the `ai_grant` audit row and the
 * member's bell (`docs/mcp.md` §3.5). The default is `grantRevocationSideEffects`
 * (`#services/ai/grant_revocation_listener`, loaded on first use); specs swap it with
 * {@link setGrantRevocationListener}. It must not throw for a side channel.
 */
export type GrantRevocationListener = (
    client: QueryClientContract,
    revoked: readonly RevokedGrant[],
    reason: GrantRevokeReason,
) => Promise<void>;

/** The production listener, imported lazily so this module stays free of the notifier at load. */
const defaultListener: GrantRevocationListener = async (client, revoked, reason) => {
    const { grantRevocationSideEffects } = await import("#services/ai/grant_revocation_listener");
    await grantRevocationSideEffects(client, revoked, reason);
};

let listener: GrantRevocationListener | null = defaultListener;

/** Installs (or with `null` removes) the {@link GrantRevocationListener}. Returns a restore function. */
export function setGrantRevocationListener(next: GrantRevocationListener | null): () => void {
    const previous = listener;
    listener = next;
    return () => {
        listener = previous;
    };
}

interface GrantRow {
    id: number | string;
    tenant_id: number | string;
    account_id: number | string;
    user_id: number | string;
    client_id: number | string | null;
}

function toRevoked(row: GrantRow): RevokedGrant {
    return {
        id: Number(row.id),
        tenantId: Number(row.tenant_id),
        accountId: Number(row.account_id),
        userId: Number(row.user_id),
        clientId: row.client_id === null ? null : Number(row.client_id),
    };
}

const RETURNING = "RETURNING id, tenant_id, account_id, user_id, client_id";

async function revokeWhere(
    client: QueryClientContract,
    where: string,
    bindings: readonly string[],
    reason: GrantRevokeReason,
    actorUserId: Id | null,
): Promise<RevokedGrant[]> {
    const actor = actorUserId === null ? "NULL" : "?";
    const actorBindings = actorUserId === null ? [] : [String(actorUserId)];
    const result = await client.rawQuery(
        `UPDATE oauth_grants
            SET revoked_at = now(), revoke_reason = ?, revoked_by_user_id = ${actor}, updated_at = now()
          WHERE revoked_at IS NULL AND ${where}
          ${RETURNING}`,
        [reason, ...actorBindings, ...bindings],
    );
    const revoked = ((result.rows ?? []) as GrantRow[]).map(toRevoked);
    if (revoked.length > 0 && listener !== null) await listener(client, revoked, reason);
    return revoked;
}

/**
 * Revokes every live grant of membership `userId` in shop `tenantId` (`docs/mcp.md` §3.5), on the
 * caller's transaction: the membership writes run it inside their locked transaction (beside the
 * editor-session revoke), so a failure aborts the membership change. Every filter names the tenant,
 * so it is correct on the admin request's RLS transaction and on a `postgres_admin` one.
 */
export async function revokeGrantsInTrx(
    client: QueryClientContract,
    tenantId: Id,
    userId: Id,
    reason: GrantRevokeReason,
    actorUserId: Id | null = null,
): Promise<RevokedGrant[]> {
    return revokeWhere(client, "tenant_id = ? AND user_id = ?", [String(tenantId), String(userId)], reason, actorUserId);
}

/**
 * Revokes one live grant (a member's disconnect, a superseded consent, token reuse, RFC 7009 revoke,
 * idle or blocked-client sweeps). Names the tenant too, so it is correct on both connections. Answers
 * the revoked grant, or `null` when it was already revoked (a same-state call is a no-op).
 */
export async function revokeGrantInTrx(
    client: QueryClientContract,
    tenantId: Id,
    grantId: Id,
    reason: GrantRevokeReason,
    actorUserId: Id | null = null,
): Promise<RevokedGrant | null> {
    const revoked = await revokeWhere(
        client,
        "tenant_id = ? AND id = ?",
        [String(tenantId), String(grantId)],
        reason,
        actorUserId,
    );
    return revoked[0] ?? null;
}

/** Revokes every live grant of shop `tenantId` (shop archived or closed, "disconnect all"). */
export async function revokeShopGrantsInTrx(
    client: QueryClientContract,
    tenantId: Id,
    reason: GrantRevokeReason,
    actorUserId: Id | null = null,
): Promise<RevokedGrant[]> {
    return revokeWhere(client, "tenant_id = ?", [String(tenantId)], reason, actorUserId);
}

/**
 * Revokes every live grant of account `accountId` in every shop (password set, account deactivated).
 * Runs on a `postgres_admin` transaction: it crosses tenants.
 */
export async function revokeAccountGrantsInTrx(
    client: QueryClientContract,
    accountId: Id,
    reason: GrantRevokeReason,
): Promise<RevokedGrant[]> {
    return revokeWhere(client, "account_id = ?", [String(accountId)], reason, null);
}
