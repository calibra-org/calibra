import type { HttpContext } from "@adonisjs/core/http";

import { recordAudit } from "#services/admin_audit_log_service";
import { AI_AUDIT_ACTIONS, AI_AUDIT_ENTITY_KINDS } from "#services/ai/audit_names";
import { mcpPublicUrl } from "#services/ai/mcp_config";
import { ActorDirectory } from "#services/members/actor_directory";
import { actingMember, currentShop } from "#services/oauth/acting_member";
import { approveAuthorization } from "#services/oauth/grants";
import { notifyConnected } from "#services/oauth/oauth_notifications";
import { currentTrx } from "#services/tenant_context";
import { aiAuthorizationValidator } from "#validators/oauth/ai_validator";

/**
 * Consent approval in the chosen shop (`docs/mcp.md` §4.2): re-checks the policy, the role and the
 * requested access, supersedes the live grant, creates the grant and the `mac_` code, answers
 * `{ redirect_to }`. Audits `ai.connection_created`, bells owners and admins, mails owners.
 */
export default class AdminAiAuthorizationsController {
    /** `POST /api/v1/admin/ai/authorizations`. */
    async store(ctx: HttpContext) {
        ctx.response.header("Cache-Control", "no-store");
        const input = await ctx.request.validateUsing(aiAuthorizationValidator);
        const member = actingMember(ctx);
        const shop = await currentShop();
        const trx = currentTrx();
        const approved = await approveAuthorization({
            trx,
            tenantId: shop.tenantId,
            issuer: mcpPublicUrl() ?? "",
            member,
            requestId: input.request_id,
            access: input.access,
            reauthToken: input.reauth_token ?? null,
        });
        await recordAudit({
            ctx,
            actorUserId: member.userId,
            action: AI_AUDIT_ACTIONS.connectionCreated,
            entityKind: AI_AUDIT_ENTITY_KINDS.grant,
            entityId: approved.grantId,
            payload: { kind: "oauth", client: approved.clientName, access: approved.access },
            trx,
        });
        const labels = await ActorDirectory.labels(shop.tenantId, [member.userId], trx);
        await notifyConnected({
            shop,
            grantId: approved.grantId,
            memberName: labels.get(member.userId)?.label ?? "",
            clientName: approved.clientName,
            access: approved.access,
        });
        return { data: { redirect_to: approved.redirectTo } };
    }
}
