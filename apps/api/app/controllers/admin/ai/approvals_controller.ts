import type { HttpContext } from "@adonisjs/core/http";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";

import { can } from "#authz/capabilities";
import { isMemberRole, type MemberRole } from "#authz/roles";
import { AiErrors } from "#exceptions/ai_error";
import { ResourceNotFoundException } from "#exceptions/domain_exceptions";
import { TeamErrors } from "#exceptions/team_error";
import McpPlan from "#models/mcp_plan";
import { recordAudit } from "#services/admin_audit_log_service";
import { AI_AUDIT_ACTIONS, AI_AUDIT_ENTITY_KINDS } from "#services/ai/audit_names";
import type { BudgetSubject } from "#services/ai/budget_service";
import { mayApprove, notifyApprovalDecided } from "#services/ai/plan_notifications";
import { PLAN_DEADLINE_SECONDS, type RenderedPlan } from "#services/ai/plan_types";
import { isPastDeadline, type PlanShop, planObject, planOperations, rebuildRendered, settleDeadline } from "#services/ai/plans";
import { ReauthService } from "#services/auth/reauth_service";
import { ActorDirectory } from "#services/members/actor_directory";
import { actingMember, currentShop } from "#services/oauth/acting_member";
import { loadAiPolicy, type StoredAiPolicy } from "#services/oauth/ai_policy_store";
import { currentTenantId, currentTrx } from "#services/tenant_context";
import { adminAiApprovalsView } from "#table_views/admin/ai_approvals";
import { aiApprovalsListValidator, aiApproveValidator } from "#validators/oauth/ai_validator";

type Member = ReturnType<typeof actingMember>;

/** The requester's current role (a removed member reads as `staff`, the least trusted). */
async function requesterRole(trx: TransactionClientContract, userId: number): Promise<MemberRole> {
    const row = (await trx.from("users").where("id", userId).whereNull("deleted_at").select("role").first()) as {
        role: string;
    } | null;
    return row && isMemberRole(row.role) ? row.role : "staff";
}

/** The connection names of `grantIds` (the name snapshot on the grant). */
async function grantNames(trx: TransactionClientContract, grantIds: number[]): Promise<Map<number, string>> {
    if (grantIds.length === 0) return new Map();
    const rows = (await trx
        .from("oauth_grants")
        .whereIn("id", [...new Set(grantIds)])
        .select("id", "name")) as Array<{
        id: number | string;
        name: string;
    }>;
    return new Map(rows.map((row) => [Number(row.id), row.name]));
}

function canSee(member: Member, plan: McpPlan): boolean {
    return Number(plan.userId) === member.userId || can(member.role, "ai.manage");
}

/**
 * Tier-3 approvals in the dashboard (`docs/mcp.md` §4.6, §7.3): the list (own plans; every plan with
 * `ai.manage`), one plan with its `rendered` rebuilt from the stored operations and the current
 * database state, approve (an approver per §7.3, a re-auth bound to `ai.approve:<mpl_id>`) and deny
 * (the requester or an approver). Refused to grants and impersonation by the route group.
 */
export default class AdminAiApprovalsController {
    /** `GET /api/v1/admin/ai/approvals`. */
    async index(ctx: HttpContext) {
        const parsed = (await aiApprovalsListValidator.validate(ctx.request.qs())) as Awaited<
            ReturnType<typeof aiApprovalsListValidator.validate>
        > & { status?: string };
        const member = actingMember(ctx);
        const trx = currentTrx();
        const tenantId = Number(currentTenantId());
        const builder = McpPlan.query({ client: trx }).where("tenant_id", tenantId);
        if (!can(member.role, "ai.manage")) builder.where("user_id", member.userId);
        if (parsed.status) builder.where("status", parsed.status);
        const { data, meta } = await adminAiApprovalsView.run(builder, parsed);
        const plans = data as McpPlan[];
        const policy = await loadAiPolicy(trx, tenantId);
        const shop = await currentShop();
        const labels = await ActorDirectory.labels(
            tenantId,
            plans.map((plan) => plan.userId),
            trx,
        );
        const names = await grantNames(
            trx,
            plans.map((plan) => Number(plan.grantId)),
        );
        const rows = [];
        for (const plan of plans) {
            const role = await requesterRole(trx, Number(plan.userId));
            rows.push({
                ...planObject(plan, await planOperations(trx, Number(plan.id)), shop),
                requester: { id: Number(plan.userId), name: labels.get(Number(plan.userId))?.label ?? null },
                client_name: names.get(Number(plan.grantId)) ?? null,
                can_approve: plan.status === "awaiting_approval" && mayApprove(member, plan, policy.selfApprove, role),
            });
        }
        return { data: rows, meta };
    }

    /** `GET /api/v1/admin/ai/approvals/:public_id`. */
    async show(ctx: HttpContext) {
        const member = actingMember(ctx);
        const trx = currentTrx();
        const plan = await this.find(member, String(ctx.params.public_id), false);
        await settleDeadline(trx, plan);
        const policy = await loadAiPolicy(trx, Number(currentTenantId()));
        return { data: await this.detail(trx, member, plan, policy, await currentShop()) };
    }

    /** `POST /api/v1/admin/ai/approvals/:public_id/approve`. */
    async approve(ctx: HttpContext) {
        const input = await ctx.request.validateUsing(aiApproveValidator);
        const member = actingMember(ctx);
        const trx = currentTrx();
        const plan = await this.find(member, String(ctx.params.public_id), true);
        const policy = await loadAiPolicy(trx, Number(currentTenantId()));
        const role = await requesterRole(trx, Number(plan.userId));
        if (!mayApprove(member, plan, policy.selfApprove, role)) {
            throw TeamErrors.roleRequired(member.role === "admin" ? "owner" : "admin");
        }
        if (isPastDeadline(plan)) throw AiErrors.planExpired();
        if (plan.status !== "awaiting_approval") throw AiErrors.planState(plan.status);
        await ReauthService.consume(
            input.reauth_token ?? null,
            member.accountId,
            member.accessTokenId,
            `ai.approve:${plan.publicId}` as `ai.approve:mpl_${string}`,
        );

        const operations = await planOperations(trx, Number(plan.id));
        const rendered = await rebuildRendered(trx, plan, operations, this.subject(plan, role, policy));
        const now = DateTime.utc();
        const expiresAt = now.plus({ seconds: PLAN_DEADLINE_SECONDS.approved });
        await trx
            .from("mcp_plans")
            .where("id", Number(plan.id))
            .update({
                status: "approved",
                expires_at: expiresAt.toJSDate(),
                decided_at: now.toJSDate(),
                decided_by_user_id: member.userId,
                rendered: JSON.stringify(rendered),
                ...(plan.kind === "customer_export" ? { export_count: rendered.count } : {}),
                updated_at: now.toJSDate(),
            });
        await plan.refresh();
        await recordAudit({
            ctx,
            actorUserId: member.userId,
            action: AI_AUDIT_ACTIONS.approvalGranted,
            entityKind: AI_AUDIT_ENTITY_KINDS.plan,
            entityId: Number(plan.id),
            payload: { plan: plan.publicId, kind: plan.kind, count: rendered.count },
            trx,
        });
        await notifyApprovalDecided(plan, "approved", member.userId);
        return { data: await this.detail(trx, member, plan, policy, await currentShop()) };
    }

    /** `POST /api/v1/admin/ai/approvals/:public_id/deny`. */
    async deny(ctx: HttpContext) {
        const member = actingMember(ctx);
        const trx = currentTrx();
        const plan = await this.find(member, String(ctx.params.public_id), true);
        if (plan.status !== "awaiting_approval" && plan.status !== "approved") throw AiErrors.planState(plan.status);
        const now = DateTime.utc();
        await trx.from("mcp_plans").where("id", Number(plan.id)).update({
            status: "denied",
            decided_at: now.toJSDate(),
            decided_by_user_id: member.userId,
            updated_at: now.toJSDate(),
        });
        await plan.refresh();
        await recordAudit({
            ctx,
            actorUserId: member.userId,
            action: AI_AUDIT_ACTIONS.approvalDenied,
            entityKind: AI_AUDIT_ENTITY_KINDS.plan,
            entityId: Number(plan.id),
            payload: { plan: plan.publicId, kind: plan.kind },
            trx,
        });
        await notifyApprovalDecided(plan, "denied", member.userId);
        const policy = await loadAiPolicy(trx, Number(currentTenantId()));
        return { data: await this.detail(trx, member, plan, policy, await currentShop()) };
    }

    /** The requester's budgets, as the plan would spend them (never lifted by the approval itself). */
    private subject(plan: McpPlan, role: MemberRole, policy: StoredAiPolicy): BudgetSubject {
        return {
            tenantId: Number(plan.tenantId),
            userId: Number(plan.userId),
            role,
            budgets: policy.budgets,
            approvedOverBudget: false,
            viaPlan: true,
        };
    }

    private async detail(trx: TransactionClientContract, member: Member, plan: McpPlan, policy: StoredAiPolicy, shop: PlanShop) {
        const operations = await planOperations(trx, Number(plan.id));
        const role = await requesterRole(trx, Number(plan.userId));
        const open = plan.status === "awaiting_approval" || plan.status === "approved";
        const rendered: RenderedPlan = open
            ? await rebuildRendered(trx, plan, operations, this.subject(plan, role, policy))
            : (plan.rendered as RenderedPlan);
        const labels = await ActorDirectory.labels(Number(plan.tenantId), [plan.userId], trx);
        const names = await grantNames(trx, [Number(plan.grantId)]);
        return {
            plan: planObject(plan, operations, shop),
            rendered,
            can_approve: plan.status === "awaiting_approval" && mayApprove(member, plan, policy.selfApprove, role),
            requester: { id: Number(plan.userId), name: labels.get(Number(plan.userId))?.label ?? null },
            client_name: names.get(Number(plan.grantId)) ?? null,
            ai_note: plan.aiNote,
        };
    }

    /** A plan of this shop the caller may see (404 otherwise). */
    private async find(member: Member, publicId: string, lock: boolean): Promise<McpPlan> {
        const query = McpPlan.query({ client: currentTrx() })
            .where("tenant_id", Number(currentTenantId()))
            .where("public_id", publicId);
        if (lock) query.forUpdate();
        const plan = await query.first();
        if (!plan || !canSee(member, plan)) throw new ResourceNotFoundException("plan not found");
        return plan;
    }
}
