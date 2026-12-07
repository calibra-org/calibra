import type { TransactionClientContract } from "@adonisjs/lucid/types/database";

import { can } from "#authz/capabilities";
import type McpPlan from "#models/mcp_plan";
import { ActorDirectory } from "#services/members/actor_directory";
import { notifyAdmins } from "#services/notifications/admin_notifier";

/**
 * The bells of tier-3 plans (`docs/mcp.md` §7.3, §7.8): a new approval goes to every member who may
 * approve it, a decision goes back to the requester. Both run on the request transaction (the bell
 * commits with the plan row). The notification names the plan's `mpl_` handle in `params.plan` so
 * the dashboard opens its approval page.
 */

/** Who may approve `plan` (§7.3 point 3), given the approver's role and the shop's `self_approve`. */
export function mayApprove(
    approver: { userId: number; role: string },
    plan: Pick<McpPlan, "userId" | "kind">,
    selfApprove: boolean,
    requesterRole: string | null,
): boolean {
    if (!can(approver.role, "ai.manage")) return false;
    if (approver.role === "owner") return true;
    if (Number(plan.userId) !== approver.userId) return true;
    if (plan.kind === "customer_export" && requesterRole === "staff") return false;
    return selfApprove;
}

/** Live members of the shop with their roles. */
async function members(trx: TransactionClientContract): Promise<Array<{ id: number; role: string }>> {
    const rows = (await trx
        .from("users")
        .whereIn("role", ["owner", "admin"])
        .whereNull("deleted_at")
        .select("id", "role")) as Array<{
        id: number | string;
        role: string;
    }>;
    return rows.map((row) => ({ id: Number(row.id), role: row.role }));
}

/** `ai.approval_requested` to every member who may approve the plan. */
export async function notifyApprovalRequested(
    trx: TransactionClientContract,
    plan: McpPlan,
    input: { clientName: string | null; requesterRole: string; selfApprove: boolean },
): Promise<void> {
    const approvers = (await members(trx)).filter((member) =>
        mayApprove({ userId: member.id, role: member.role }, plan, input.selfApprove, input.requesterRole),
    );
    if (approvers.length === 0) return;
    const labels = await ActorDirectory.labels(Number(plan.tenantId), [plan.userId], trx);
    await notifyAdmins({
        type: "ai.approval_requested",
        titleKey: "notifications.ai_approval_requested.title",
        bodyKey: "notifications.ai_approval_requested.body",
        params: {
            member: labels.get(Number(plan.userId))?.label ?? "",
            client: input.clientName ?? "",
            tool: plan.tool,
            plan: plan.publicId,
        },
        entityKind: "ai_plan",
        entityId: Number(plan.id),
        userIds: approvers.map((member) => member.id),
    });
}

const DECISION_LABEL = { approved: "تأیید شد", denied: "رد شد" } as const;

/** `ai.approval_decided` to the requester (not when they decided it themselves). */
export async function notifyApprovalDecided(plan: McpPlan, decision: "approved" | "denied", deciderId: number): Promise<void> {
    if (Number(plan.userId) === deciderId) return;
    await notifyAdmins({
        type: "ai.approval_decided",
        titleKey: "notifications.ai_approval_decided.title",
        bodyKey: "notifications.ai_approval_decided.body",
        params: { decision: DECISION_LABEL[decision], plan: plan.publicId, tool: plan.tool },
        entityKind: "ai_plan",
        entityId: Number(plan.id),
        userIds: [Number(plan.userId)],
    });
}
