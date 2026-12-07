import logger from "@adonisjs/core/services/logger";
import type { QueryClientContract, TransactionClientContract } from "@adonisjs/lucid/types/database";
import transmit from "@adonisjs/transmit/services/main";

import { AI_AUDIT_ACTIONS, AI_AUDIT_ENTITY_KINDS } from "#services/ai/audit_names";
import type { RevokedGrant } from "#services/ai/grant_revocation";
import type { GrantRevokeReason } from "#services/ai/grant_types";
import { recordGrantRevocations } from "#services/ai/mcp_metrics";
import { recordSecurityEvent } from "#services/ai/security_events";
import { notificationChannel, type NotificationPushEvent } from "#services/notifications/admin_notifier";

/**
 * The side channels of every grant revocation (`docs/mcp.md` §3.5): a `grant_revoked` security event
 * (after commit), an `ai_grant` audit row and the member's bell (`ai.connection_revoked`, except when
 * the member revoked it themselves), plus the revocation counter.
 *
 * The audit and bell rows are written on the revoking client with an **explicit `tenant_id`**, so the
 * same code is right on an admin request's RLS transaction (same tenant) and on a tenant-less
 * `postgres_admin` transaction (password change, deactivation, introspection, the sweep) without a
 * tenant context, which `notifyAdmins` would need. They run in a savepoint: a failed side write never
 * aborts the revocation.
 */
export async function grantRevocationSideEffects(
    client: QueryClientContract,
    revoked: readonly RevokedGrant[],
    reason: GrantRevokeReason,
): Promise<void> {
    recordGrantRevocations(reason, revoked.length);
    for (const grant of revoked) {
        recordSecurityEvent(
            {
                event: "grant_revoked",
                reason,
                tenantId: grant.tenantId,
                grantId: grant.id,
                clientId: grant.clientId,
                accountId: grant.accountId,
            },
            client,
        );
    }
    const trx = client as TransactionClientContract;
    if (!trx.isTransaction || typeof trx.transaction !== "function") return;
    try {
        const names = await trx.transaction(async (savepoint) => {
            const rows = (await savepoint
                .from("oauth_grants")
                .whereIn(
                    "id",
                    revoked.map((grant) => grant.id),
                )
                .select("id", "name", "revoked_by_user_id")) as Array<{
                id: number | string;
                name: string;
                revoked_by_user_id: number | string | null;
            }>;
            const byId = new Map(rows.map((row) => [Number(row.id), row]));
            const now = new Date();
            await savepoint.table("admin_audit_log").insert(
                revoked.map((grant) => {
                    const row = byId.get(grant.id);
                    return {
                        tenant_id: grant.tenantId,
                        actor_user_id:
                            row?.revoked_by_user_id === null || row === undefined ? null : Number(row.revoked_by_user_id),
                        action: AI_AUDIT_ACTIONS.connectionRevoked,
                        entity_kind: AI_AUDIT_ENTITY_KINDS.grant,
                        entity_id: grant.id,
                        payload: JSON.stringify({ reason, user_id: grant.userId, client_id: grant.clientId }),
                        occurred_at: now,
                    };
                }),
            );
            if (reason === "user_revoked") return [];
            await savepoint.table("admin_notifications").insert(
                revoked.map((grant) => ({
                    tenant_id: grant.tenantId,
                    user_id: grant.userId,
                    type: "ai.connection_revoked",
                    title_key: "notifications.ai_connection_revoked.title",
                    body_key: "notifications.ai_connection_revoked.body",
                    params: JSON.stringify({ client: byId.get(grant.id)?.name ?? "", reason }),
                    entity_kind: AI_AUDIT_ENTITY_KINDS.grant,
                    entity_id: grant.id,
                })),
            );
            return revoked;
        });
        if (names.length > 0) {
            trx.after("commit", () => {
                for (const grant of names) {
                    transmit.broadcast(notificationChannel(grant.tenantId, grant.userId), {
                        type: "created",
                    } satisfies NotificationPushEvent as never);
                }
            });
        }
    } catch (error) {
        logger.warn({ err: error, reason }, "ai grant revocation side effects failed");
    }
}
