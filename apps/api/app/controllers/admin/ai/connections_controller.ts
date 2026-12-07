import type { HttpContext } from "@adonisjs/core/http";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";

import { can } from "#authz/capabilities";
import { ResourceNotFoundException } from "#exceptions/domain_exceptions";
import { TeamErrors } from "#exceptions/team_error";
import OauthGrant from "#models/oauth_grant";
import { recordAudit } from "#services/admin_audit_log_service";
import { AI_AUDIT_ACTIONS, AI_AUDIT_ENTITY_KINDS } from "#services/ai/audit_names";
import { revokeGrantInTrx, revokeShopGrantsInTrx } from "#services/ai/grant_revocation";
import { ReauthService } from "#services/auth/reauth_service";
import { actingMember } from "#services/oauth/acting_member";
import { connectionSources, type GrantListRow } from "#services/oauth/connections";
import { currentTenantId, currentTrx } from "#services/tenant_context";
import { adminAiConnectionsView } from "#table_views/admin/ai_connections";
import { aiConnectionObject } from "#transformers/ai_transformer";
import { aiConnectionsListValidator, aiDisconnectAllValidator } from "#validators/oauth/ai_validator";

const GRANT_COLUMNS = ["id", "kind", "name", "access", "user_id", "client_id", "created_at", "last_used_at", "revoked_at", "revoke_reason"];

interface GrantDbRow {
    id: number | string;
    kind: string;
    name: string;
    access: string;
    user_id: number | string;
    client_id: number | string | null;
    created_at: Date;
    last_used_at: Date;
    revoked_at: Date | null;
    revoke_reason: string | null;
}

function listRow(row: GrantDbRow): GrantListRow {
    return {
        id: row.id,
        kind: row.kind,
        name: row.name,
        access: row.access,
        userId: row.user_id,
        clientId: row.client_id,
        createdAt: row.created_at,
        lastUsedAt: row.last_used_at,
        revokedAt: row.revoked_at,
        revokeReason: row.revoke_reason,
    };
}

async function loadGrant(trx: TransactionClientContract, tenantId: number, id: number, forUpdate = false): Promise<GrantDbRow | null> {
    const query = trx.from("oauth_grants").where("tenant_id", tenantId).where("id", id).select(GRANT_COLUMNS);
    if (forUpdate) query.forUpdate();
    return ((await query.first()) as GrantDbRow | null) ?? null;
}

/**
 * Connected AI apps (`docs/mcp.md` §4.3): the member's own live connections (all with `ai.manage`),
 * revoke one, and the owner's "disconnect all" with a purpose-bound re-auth. The revocation's own
 * side effects (security event, `ai.connection_revoked` audit, bell) belong to the grant-revocation
 * listener (§3.5).
 */
export default class AdminAiConnectionsController {
    /** `GET /api/v1/admin/ai/connections`. */
    async index(ctx: HttpContext) {
        const parsed = await aiConnectionsListValidator.validate(ctx.request.qs());
        const member = actingMember(ctx);
        const scope = (parsed as { scope?: "mine" | "all" }).scope ?? "mine";
        if (scope === "all" && !can(member.role, "ai.manage")) throw TeamErrors.roleRequired("admin");
        const tenantId = Number(currentTenantId());
        const trx = currentTrx();

        const builder = OauthGrant.query({ client: trx }).where("tenant_id", tenantId).whereNull("revoked_at");
        if (scope === "mine") builder.where("user_id", member.userId);
        const { data, meta } = await adminAiConnectionsView.run(builder, parsed);
        const grants = (data as OauthGrant[]).map(
            (grant): GrantListRow => ({
                id: grant.id,
                kind: grant.kind,
                name: grant.name,
                access: grant.access,
                userId: grant.userId,
                clientId: grant.clientId,
                createdAt: grant.createdAt,
                lastUsedAt: grant.lastUsedAt,
                revokedAt: grant.revokedAt,
                revokeReason: grant.revokeReason,
            }),
        );
        const sources = await connectionSources(trx, tenantId, grants);
        return { data: sources.map(aiConnectionObject), meta };
    }

    /** `DELETE /api/v1/admin/ai/connections/:id`. */
    async destroy(ctx: HttpContext) {
        const member = actingMember(ctx);
        const tenantId = Number(currentTenantId());
        const trx = currentTrx();
        const id = Number(ctx.params.id);
        if (!Number.isSafeInteger(id) || id <= 0) throw new ResourceNotFoundException("connection not found");
        const grant = await loadGrant(trx, tenantId, id, true);
        if (!grant) throw new ResourceNotFoundException("connection not found");

        const own = Number(grant.user_id) === member.userId;
        if (!own) {
            if (!can(member.role, "ai.manage")) throw new ResourceNotFoundException("connection not found");
            if (member.role !== "owner") {
                const holder = (await trx
                    .from("users")
                    .where("tenant_id", tenantId)
                    .where("id", String(grant.user_id))
                    .select("role")
                    .first()) as { role: string } | null;
                if (holder?.role === "owner") throw TeamErrors.roleRequired("owner");
            }
        }

        if (grant.revoked_at === null) {
            await revokeGrantInTrx(trx, tenantId, id, own ? "user_revoked" : "admin_revoked", member.userId);
        }
        const fresh = (await loadGrant(trx, tenantId, id))!;
        const [source] = await connectionSources(trx, tenantId, [listRow(fresh)]);
        return { data: aiConnectionObject(source!) };
    }

    /** `DELETE /api/v1/admin/ai/connections`. */
    async destroyAll(ctx: HttpContext) {
        const input = await ctx.request.validateUsing(aiDisconnectAllValidator);
        const member = actingMember(ctx);
        await ReauthService.consume(input.reauth_token ?? null, member.accountId, member.accessTokenId, "ai.disconnect_all");
        const tenantId = Number(currentTenantId());
        const trx = currentTrx();
        const revoked = await revokeShopGrantsInTrx(trx, tenantId, "owner_revoked_all", member.userId);
        if (revoked.length > 0) {
            await recordAudit({
                ctx,
                actorUserId: member.userId,
                action: AI_AUDIT_ACTIONS.connectionsRevokedAll,
                entityKind: AI_AUDIT_ENTITY_KINDS.grant,
                entityId: null,
                payload: { revoked: revoked.length },
                trx,
            });
        }
        return { data: { revoked: revoked.length } };
    }
}
