import type { HttpContext } from "@adonisjs/core/http";

import { recordAudit } from "#services/admin_audit_log_service";
import { AI_AUDIT_ACTIONS, AI_AUDIT_ENTITY_KINDS } from "#services/ai/audit_names";
import { recordSecurityEvent } from "#services/ai/security_events";
import { ActorDirectory } from "#services/members/actor_directory";
import { actingMember, currentShop } from "#services/oauth/acting_member";
import { connectionSources } from "#services/oauth/connections";
import { createPersonalToken } from "#services/oauth/grants";
import { notifyPersonalToken } from "#services/oauth/oauth_notifications";
import { currentTrx } from "#services/tenant_context";
import { aiConnectionObject } from "#transformers/ai_transformer";
import { aiPersonalTokenValidator } from "#validators/oauth/ai_validator";

/**
 * Personal access tokens (`docs/mcp.md` §4.3): `raayti_mpt_…`, shown once, purpose-bound re-auth
 * (`ai.token`), at most 10 live per member per shop. Audits `ai.personal_token_created`, bells and
 * mails owners, writes the `personal_token_created` security event.
 */
export default class AdminAiPersonalTokensController {
    /** `POST /api/v1/admin/ai/personal-tokens`. */
    async store(ctx: HttpContext) {
        ctx.response.header("Cache-Control", "no-store");
        const input = await ctx.request.validateUsing(aiPersonalTokenValidator);
        const member = actingMember(ctx);
        const shop = await currentShop();
        const trx = currentTrx();
        const created = await createPersonalToken({
            trx,
            tenantId: shop.tenantId,
            member,
            name: input.name,
            access: input.access,
            expiresInDays: input.expires_in_days ?? null,
            reauthToken: input.reauth_token ?? "",
        });
        await recordAudit({
            ctx,
            actorUserId: member.userId,
            action: AI_AUDIT_ACTIONS.personalTokenCreated,
            entityKind: AI_AUDIT_ENTITY_KINDS.grant,
            entityId: created.grantId,
            payload: { kind: "personal", name: input.name, access: input.access, expires_in_days: input.expires_in_days ?? null },
            trx,
        });
        const grant = (await trx
            .from("oauth_grants")
            .where("tenant_id", shop.tenantId)
            .where("id", created.grantId)
            .select(
                "id",
                "kind",
                "name",
                "access",
                "user_id",
                "client_id",
                "created_at",
                "last_used_at",
                "revoked_at",
                "revoke_reason",
            )
            .firstOrFail()) as GrantRow;
        const [source] = await connectionSources(trx, shop.tenantId, [
            {
                id: grant.id,
                kind: grant.kind,
                name: grant.name,
                access: grant.access,
                userId: grant.user_id,
                clientId: grant.client_id,
                createdAt: grant.created_at,
                lastUsedAt: grant.last_used_at,
                revokedAt: grant.revoked_at,
                revokeReason: grant.revoke_reason,
            },
        ]);
        recordSecurityEvent(
            {
                event: "personal_token_created",
                tenantId: shop.tenantId,
                grantId: created.grantId,
                accountId: member.accountId,
                ip: ctx.request.ip(),
            },
            trx,
        );
        const labels = await ActorDirectory.labels(shop.tenantId, [member.userId], trx);
        await notifyPersonalToken({
            shop,
            grantId: created.grantId,
            memberName: labels.get(member.userId)?.label ?? "",
            name: input.name,
        });
        ctx.response.status(201);
        return { data: { connection: aiConnectionObject(source!), token: created.token } };
    }
}

interface GrantRow {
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
