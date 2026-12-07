import type { HttpContext } from "@adonisjs/core/http";
import { errors as vineErrors } from "@vinejs/vine";
import { isIP } from "node:net";

import { MEMBER_ROLES, type MemberRole } from "#authz/roles";
import { recordAudit } from "#services/admin_audit_log_service";
import { AI_AUDIT_ACTIONS, AI_AUDIT_ENTITY_KINDS } from "#services/ai/audit_names";
import {
    AI_BUDGET_HARD_CEILINGS,
    AI_BUDGET_METRICS,
    type AiBudgetMetric,
    type AiBudgetOverrides,
    type AiPolicyValues,
    budgetLimitsFor,
} from "#services/ai/policy_defaults";
import { ActorDirectory } from "#services/members/actor_directory";
import { actingMember } from "#services/oauth/acting_member";
import { loadAiPolicy, type StoredAiPolicy } from "#services/oauth/ai_policy_store";
import { currentTenantId, currentTrx } from "#services/tenant_context";
import { aiPolicyObject } from "#transformers/ai_transformer";
import { aiPolicyUpdateValidator } from "#validators/oauth/ai_validator";

type PolicyPatch = Awaited<ReturnType<typeof aiPolicyUpdateValidator.validate>>;

function invalid(field: string, rule: string, message: string): never {
    throw new vineErrors.E_VALIDATION_ERROR([{ field, rule, message }]);
}

/** Merges the partial per-role budgets into the stored overrides (`null` resets every override). */
function mergeBudgets(stored: AiBudgetOverrides | null, patch: PolicyPatch["budgets"]): AiBudgetOverrides | null {
    if (patch === undefined) return stored;
    if (patch === null) return null;
    const out: AiBudgetOverrides = {};
    for (const role of MEMBER_ROLES) {
        const merged: Partial<Record<AiBudgetMetric, number>> = { ...stored?.[role] };
        const incoming = (patch as Record<string, Record<string, number | undefined> | undefined>)[role];
        for (const metric of AI_BUDGET_METRICS) {
            const value = incoming?.[metric];
            if (typeof value === "number") merged[metric] = value;
        }
        if (Object.keys(merged).length > 0) out[role] = merged;
    }
    return Object.keys(out).length > 0 ? out : null;
}

/** Refuses an override above a hard ceiling, and a staff limit above the admin's (or an admin's above the owner's). */
function checkBudgets(budgets: AiBudgetOverrides | null): void {
    for (const role of MEMBER_ROLES) {
        for (const metric of AI_BUDGET_METRICS) {
            const value = budgets?.[role]?.[metric];
            const ceiling = AI_BUDGET_HARD_CEILINGS[metric];
            if (typeof value === "number" && ceiling !== undefined && value > ceiling) {
                invalid(`budgets.${role}.${metric}`, "max", `At most ${ceiling}.`);
            }
        }
    }
    const order: MemberRole[] = ["staff", "admin", "owner"];
    for (let i = 0; i < order.length - 1; i += 1) {
        const lower = budgetLimitsFor(order[i]!, budgets);
        const higher = budgetLimitsFor(order[i + 1]!, budgets);
        for (const metric of AI_BUDGET_METRICS) {
            if (lower[metric] > higher[metric]) {
                invalid(`budgets.${order[i]}.${metric}`, "role_order", `Cannot exceed the ${order[i + 1]} limit.`);
            }
        }
    }
}

function normalizeHosts(hosts: readonly string[]): string[] {
    const out: string[] = [];
    hosts.forEach((raw, index) => {
        const host = raw.trim().toLowerCase();
        if (isIP(host) !== 0 || /^[0-9.]+$/.test(host))
            invalid(`media_import_hosts.${index}`, "hostname", "Enter a host name, not an IP address.");
        if (!out.includes(host)) out.push(host);
    });
    return out;
}

function comparable(policy: AiPolicyValues) {
    return JSON.stringify({
        enabled: policy.enabled,
        staffMode: policy.staffMode,
        selfApprove: policy.selfApprove,
        unverifiedClients: policy.unverifiedClients,
        mediaImportHosts: [...policy.mediaImportHosts],
        budgets: Object.fromEntries(MEMBER_ROLES.map((role) => [role, budgetLimitsFor(role, policy.budgets)])),
        overrides: policy.budgets,
    });
}

async function present(policy: StoredAiPolicy, tenantId: number) {
    let updatedBy: { id: number; name: string | null } | null = null;
    if (policy.updatedByUserId !== null) {
        const labels = await ActorDirectory.labels(tenantId, [policy.updatedByUserId], currentTrx());
        updatedBy = { id: policy.updatedByUserId, name: labels.get(policy.updatedByUserId)?.label ?? null };
    }
    return { data: aiPolicyObject(policy, updatedBy) };
}

/**
 * The shop's AI policy (`docs/mcp.md` §4.4): read for every member, owner-only PATCH with a
 * same-value no-op (settle-then-persist): no write, no audit row.
 */
export default class AdminAiPolicyController {
    /** `GET /api/v1/admin/ai/policy`. */
    async show() {
        const tenantId = Number(currentTenantId());
        return present(await loadAiPolicy(currentTrx(), tenantId), tenantId);
    }

    /** `PATCH /api/v1/admin/ai/policy`. */
    async update(ctx: HttpContext) {
        const patch = await ctx.request.validateUsing(aiPolicyUpdateValidator);
        const member = actingMember(ctx);
        const tenantId = Number(currentTenantId());
        const trx = currentTrx();
        await trx.rawQuery("SELECT pg_advisory_xact_lock(hashtext(?))", [`ai_policy:${tenantId}`]);
        const current = await loadAiPolicy(trx, tenantId);

        const next: AiPolicyValues = {
            enabled: patch.enabled ?? current.enabled,
            staffMode: patch.staff_mode ?? current.staffMode,
            selfApprove: patch.self_approve ?? current.selfApprove,
            unverifiedClients: patch.unverified_clients ?? current.unverifiedClients,
            mediaImportHosts: patch.media_import_hosts ? normalizeHosts(patch.media_import_hosts) : [...current.mediaImportHosts],
            budgets: mergeBudgets(current.budgets, patch.budgets),
        };
        checkBudgets(next.budgets);
        if (comparable(next) === comparable(current)) return present(current, tenantId);

        await trx
            .table("ai_policies")
            .insert({
                tenant_id: tenantId,
                enabled: next.enabled,
                staff_mode: next.staffMode,
                self_approve: next.selfApprove,
                unverified_clients: next.unverifiedClients,
                media_import_hosts: JSON.stringify(next.mediaImportHosts),
                budgets: next.budgets === null ? null : JSON.stringify(next.budgets),
                updated_by_user_id: member.userId,
                updated_at: new Date(),
            })
            .onConflict("tenant_id")
            .merge();
        await recordAudit({
            ctx,
            actorUserId: member.userId,
            action: AI_AUDIT_ACTIONS.policyChanged,
            entityKind: AI_AUDIT_ENTITY_KINDS.policy,
            entityId: tenantId,
            payload: { from: snapshot(current), to: snapshot(next) },
            trx,
        });
        return present(await loadAiPolicy(trx, tenantId), tenantId);
    }
}

function snapshot(policy: AiPolicyValues) {
    return {
        enabled: policy.enabled,
        staff_mode: policy.staffMode,
        self_approve: policy.selfApprove,
        unverified_clients: policy.unverifiedClients,
        media_import_hosts: [...policy.mediaImportHosts],
        budgets: policy.budgets,
    };
}
