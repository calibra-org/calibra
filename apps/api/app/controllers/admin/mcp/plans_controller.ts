import type { HttpContext } from "@adonisjs/core/http";

import { ResourceNotFoundException } from "#exceptions/domain_exceptions";
import McpPlan from "#models/mcp_plan";
import { recordAudit } from "#services/admin_audit_log_service";
import { AI_AUDIT_ACTIONS, AI_AUDIT_ENTITY_KINDS } from "#services/ai/audit_names";
import { notifyApprovalRequested } from "#services/ai/plan_notifications";
import {
    assertPlanBodySize,
    claimPlan,
    completePlan,
    createPlan,
    createPlanValidator,
    grantPlan,
    nextExportPage,
    planObject,
    planOperations,
    settleDeadline,
} from "#services/ai/plans";
import { mintHandle } from "#services/ai/tokens";
import { currentShop } from "#services/oauth/acting_member";
import { currentTrx } from "#services/tenant_context";

/**
 * Plans for `apps/mcp` (`docs/mcp.md` §4.6): create (the API validates, renders and tiers), read,
 * claim, complete, and the customer-export pages. Grant requests only (`mcp: "only"`); each plan
 * belongs to the grant that created it, and every other caller gets 404.
 */
export default class AdminMcpPlansController {
    /** `POST /api/v1/admin/mcp/plans`. */
    async store(ctx: HttpContext) {
        const mcp = ctx.mcp!;
        assertPlanBodySize(ctx.request.body());
        const input = await createPlanValidator.validate(ctx.request.body());
        const trx = currentTrx();
        const created = await createPlan(trx, mcp, input, mintHandle("mpl_"));
        const plan = await McpPlan.query({ client: trx }).where("id", created.id).firstOrFail();
        if (created.tier === 3) {
            await recordAudit({
                ctx,
                actorUserId: mcp.grant.userId,
                action: AI_AUDIT_ACTIONS.approvalRequested,
                entityKind: AI_AUDIT_ENTITY_KINDS.plan,
                entityId: created.id,
                payload: { plan: plan.publicId, kind: plan.kind, tool: plan.tool, approval_reason: plan.approvalReason },
                trx,
            });
            await notifyApprovalRequested(trx, plan, {
                clientName: mcp.clientName,
                requesterRole: mcp.grant.role,
                selfApprove: mcp.policy.selfApprove,
            });
        }
        return ctx.response
            .status(201)
            .send({ data: planObject(plan, await planOperations(trx, created.id), await currentShop()) });
    }

    /**
     * `GET /api/v1/admin/mcp/plans/:public_id`. With `claim`, the only reads that carry each
     * operation's stored request (`method`, `path`, `body`, `consumed`): `plan_apply` is stateless
     * and replays them exactly as they were hashed.
     */
    async show(ctx: HttpContext) {
        const trx = currentTrx();
        const plan = await this.find(ctx, false);
        await settleDeadline(trx, plan);
        return { data: planObject(plan, await planOperations(trx, Number(plan.id)), await currentShop(), { requests: true }) };
    }

    /** `POST /api/v1/admin/mcp/plans/:public_id/claim`. */
    async claim(ctx: HttpContext) {
        const trx = currentTrx();
        const plan = await this.find(ctx, true);
        await claimPlan(trx, ctx.mcp!, plan);
        return { data: planObject(plan, await planOperations(trx, Number(plan.id)), await currentShop(), { requests: true }) };
    }

    /** `POST /api/v1/admin/mcp/plans/:public_id/complete`. */
    async complete(ctx: HttpContext) {
        const trx = currentTrx();
        const plan = await this.find(ctx, true);
        const operations = await planOperations(trx, Number(plan.id));
        await completePlan(trx, ctx.mcp!, plan, operations);
        await recordAudit({
            ctx,
            actorUserId: ctx.mcp!.grant.userId,
            action: AI_AUDIT_ACTIONS.planApplied,
            entityKind: AI_AUDIT_ENTITY_KINDS.plan,
            entityId: Number(plan.id),
            payload: { plan: plan.publicId, kind: plan.kind, status: plan.status, result: plan.result },
            trx,
        });
        return { data: planObject(plan, operations, await currentShop()) };
    }

    /** `POST /api/v1/admin/mcp/plans/:public_id/export/next`. */
    async exportNext(ctx: HttpContext) {
        const plan = await this.find(ctx, true);
        return { data: await nextExportPage(currentTrx(), ctx.mcp!, plan) };
    }

    private async find(ctx: HttpContext, lock: boolean): Promise<McpPlan> {
        const plan = await grantPlan(currentTrx(), ctx.mcp!, String(ctx.params.public_id), lock);
        if (!plan) throw new ResourceNotFoundException("plan not found");
        return plan;
    }
}
