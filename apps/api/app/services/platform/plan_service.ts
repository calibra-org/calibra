import type { HttpContext } from "@adonisjs/core/http";
import db from "@adonisjs/lucid/services/db";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";

import { PlatformError } from "#exceptions/platform_error";
import Plan from "#models/plan";
import { PlatformAudit } from "#services/platform/platform_audit";
import { invalidateTenantResolution } from "#services/platform/tenant_cache";
import { ReorderMismatchError, reorderSiblings } from "#services/reorder_service";
import { type PlanCounts, toPlan } from "#transformers/platform/plan_transformer";
import { CUSTOM_LIMIT_KEY_RE } from "#validators/platform/plan_validator";

function admin() {
    return db.connection("postgres_admin");
}

export interface PlanFields {
    name?: string;
    description?: string | null;
    monthly_price?: number;
    yearly_price?: number;
    setup_fee?: number;
    trial_days?: number;
    db_tier?: "shared" | "dedicated";
    is_default?: boolean;
    sort_order?: number;
    limits?: Record<string, number>;
}

const COLUMN_FIELDS = [
    "name",
    "description",
    "monthly_price",
    "yearly_price",
    "setup_fee",
    "trial_days",
    "db_tier",
    "sort_order",
] as const;

/**
 * Plan catalogue rules for the control plane. Plans are global reference data (no RLS). Invariants:
 * at most one default, an archived plan is never the default (also a DB CHECK), a plan that any
 * tenant still references can't be deleted (FK RESTRICT surfaced as 409 `E_PLAN_IN_USE`), and a DB
 * tier change on a plan with shops needs an explicit confirmation — it never alters existing tenants
 * (`tenants.db_tier` is the effective tier; promotion is a separate future flow).
 */
export class PlanService {
    /**
     * `tenant_count` = non-deleted shops on the plan. `active_subscription_count` = subscriptions on
     * the plan that aren't canceled (trialing, active or past due) for non-deleted shops.
     */
    async counts(planIds: number[]): Promise<Map<number, PlanCounts>> {
        const out = new Map<number, PlanCounts>();
        for (const id of planIds) out.set(id, { tenantCount: 0, activeSubscriptionCount: 0 });
        if (planIds.length === 0) return out;
        const rows = (
            await admin().rawQuery(
                `SELECT t.plan_id, COUNT(*)::int AS total,
                        COUNT(s.id) FILTER (WHERE s.status <> 'canceled')::int AS active
                 FROM tenants t LEFT JOIN subscriptions s ON s.tenant_id = t.id
                 WHERE t.deleted_at IS NULL AND t.plan_id = ANY(:ids) GROUP BY t.plan_id`,
                { ids: planIds },
            )
        ).rows as Array<{ plan_id: string; total: number; active: number }>;
        for (const row of rows) out.set(Number(row.plan_id), { tenantCount: row.total, activeSubscriptionCount: row.active });
        return out;
    }

    async list(includeArchived: boolean) {
        const query = Plan.query({ client: admin() }).orderBy("sort_order", "asc").orderBy("id", "asc");
        if (!includeArchived) query.whereNull("archived_at");
        const plans = await query;
        const counts = await this.counts(plans.map((p) => Number(p.id)));
        return plans.map((p) => toPlan(p, counts.get(Number(p.id))));
    }

    async present(id: number) {
        const plan = await this.find(id);
        const counts = await this.counts([id]);
        return toPlan(plan, counts.get(id));
    }

    async find(id: number): Promise<Plan> {
        const plan = await Plan.query({ client: admin() }).where("id", id).first();
        if (!plan) throw new PlatformError(404, "E_PLAN_NOT_FOUND", "Plan not found");
        return plan;
    }

    /** Reject malformed custom limit keys (VineJS records can't validate keys). */
    private assertLimits(limits: Record<string, number> | undefined): void {
        if (!limits) return;
        const bad = Object.keys(limits).find((k) => !CUSTOM_LIMIT_KEY_RE.test(k));
        if (bad) throw new PlatformError(422, "E_INVALID_LIMIT_KEY", `Invalid limit key "${bad}"`, { field: "limits" });
    }

    private columns(fields: PlanFields, now: string): Record<string, unknown> {
        const patch: Record<string, unknown> = { updated_at: now };
        for (const key of COLUMN_FIELDS) if (fields[key] !== undefined) patch[key] = fields[key];
        if (fields.limits !== undefined) patch.limits = JSON.stringify(fields.limits);
        return patch;
    }

    async create(ctx: HttpContext, fields: PlanFields & { key: string }) {
        this.assertLimits(fields.limits);
        const clash = await admin().from("plans").where("key", fields.key).first();
        if (clash) throw new PlatformError(409, "E_PLAN_TAKEN", "Plan key already exists", { field: "key" });

        const now = DateTime.utc().toSQL()!;
        const id = await admin().transaction(async (trx) => {
            if (fields.is_default) await trx.from("plans").update({ is_default: false, updated_at: now });
            const rows = await trx
                .table("plans")
                .insert({
                    ...this.columns(fields, now),
                    sort_order: fields.sort_order ?? (await this.nextSortOrder(trx)),
                    key: fields.key,
                    db_tier: fields.db_tier ?? "shared",
                    is_default: fields.is_default ?? false,
                    limits: JSON.stringify(fields.limits ?? {}),
                    created_at: now,
                })
                .returning(["id"]);
            const planId = Number(rows[0].id);
            await PlatformAudit.record(
                ctx,
                { action: "plan.create", entityKind: "plan", entityId: planId, payload: fields },
                trx,
            );
            return planId;
        });
        return this.present(id);
    }

    async update(ctx: HttpContext, id: number, fields: PlanFields & { confirm_db_tier_change?: boolean }) {
        this.assertLimits(fields.limits);
        const plan = await this.find(id);
        if (fields.is_default === true && plan.archivedAt) {
            throw new PlatformError(422, "E_PLAN_ARCHIVED", "An archived plan can't be the default", { field: "is_default" });
        }
        if (fields.is_default === false && plan.isDefault) {
            throw new PlatformError(409, "E_PLAN_IS_DEFAULT", "Choose another default plan instead of unsetting this one");
        }
        if (fields.db_tier !== undefined && fields.db_tier !== plan.dbTier && fields.confirm_db_tier_change !== true) {
            const tenantCount = (await this.counts([id])).get(id)?.tenantCount ?? 0;
            if (tenantCount > 0) {
                throw new PlatformError(
                    409,
                    "E_DB_TIER_CONFIRM_REQUIRED",
                    "Changing the database tier needs confirmation — existing shops keep their current tier",
                    { tenant_count: tenantCount },
                );
            }
        }

        const now = DateTime.utc().toSQL()!;
        const { confirm_db_tier_change: _confirm, ...rest } = fields;
        await admin().transaction(async (trx) => {
            if (fields.is_default === true)
                await trx.from("plans").whereNot("id", id).update({ is_default: false, updated_at: now });
            await trx
                .from("plans")
                .where("id", id)
                .update({
                    ...this.columns(rest, now),
                    ...(fields.is_default !== undefined ? { is_default: fields.is_default } : {}),
                });
            await PlatformAudit.record(ctx, { action: "plan.update", entityKind: "plan", entityId: id, payload: rest }, trx);
        });
        await invalidateTenantResolution();
        return this.present(id);
    }

    /**
     * Drag-and-drop display order of the live (non-archived) catalogue: `ids` is every live plan in
     * its new order; `sort_order` becomes `0..n-1`. Archived plans keep their value. An unchanged
     * order writes nothing and records no audit row.
     */
    async reorder(ctx: HttpContext, ids: number[]) {
        await admin().transaction(async (trx) => {
            let changed: boolean;
            try {
                ({ changed } = await reorderSiblings({
                    model: Plan,
                    attribute: "sortOrder",
                    ids,
                    client: trx,
                    scope: (query) => query.whereNull("archived_at"),
                }));
            } catch (error) {
                if (!(error instanceof ReorderMismatchError)) throw error;
                throw new PlatformError(422, "E_PLAN_REORDER_MISMATCH", "Send every active plan exactly once", { field: "ids" });
            }
            if (changed)
                await PlatformAudit.record(
                    ctx,
                    { action: "plan.reorder", entityKind: "plan", entityId: null, payload: { ids } },
                    trx,
                );
        });
        return this.list(false);
    }

    /** A new plan lands at the end of the catalogue, never ahead of hand-ordered ones. */
    private async nextSortOrder(trx: TransactionClientContract): Promise<number> {
        const row = await trx.from("plans").max("sort_order as max").first();
        const max = (row as { max?: number | string | null } | undefined)?.max;
        return max === null || max === undefined ? 0 : Number(max) + 1;
    }

    async archive(ctx: HttpContext, id: number) {
        const plan = await this.find(id);
        if (plan.isDefault) throw new PlatformError(409, "E_PLAN_IS_DEFAULT", "The default plan can't be archived");
        const now = DateTime.utc().toSQL()!;
        await admin().transaction(async (trx) => {
            await trx.from("plans").where("id", id).update({ archived_at: now, updated_at: now });
            await PlatformAudit.record(ctx, { action: "plan.archive", entityKind: "plan", entityId: id }, trx);
        });
        return this.present(id);
    }

    async unarchive(ctx: HttpContext, id: number) {
        await this.find(id);
        const now = DateTime.utc().toSQL()!;
        await admin().transaction(async (trx) => {
            await trx.from("plans").where("id", id).update({ archived_at: null, updated_at: now });
            await PlatformAudit.record(ctx, { action: "plan.unarchive", entityKind: "plan", entityId: id }, trx);
        });
        return this.present(id);
    }

    /** Hard delete — only for a plan nothing references (soft-deleted tenants still hold the FK). */
    async destroy(ctx: HttpContext, id: number) {
        const plan = await this.find(id);
        if (plan.isDefault) throw new PlatformError(409, "E_PLAN_IS_DEFAULT", "The default plan can't be deleted");
        const refs = await admin().from("tenants").where("plan_id", id).count("* as n").first();
        const tenantCount = Number(refs?.n ?? 0);
        const pending = await admin().from("subscriptions").where("pending_plan_id", id).count("* as n").first();
        if (tenantCount > 0 || Number(pending?.n ?? 0) > 0) {
            throw new PlatformError(409, "E_PLAN_IN_USE", "Shops still use this plan", { tenant_count: tenantCount });
        }
        await admin().transaction(async (trx) => {
            await trx.from("plans").where("id", id).delete();
            await PlatformAudit.record(
                ctx,
                { action: "plan.delete", entityKind: "plan", entityId: id, payload: { key: plan.key } },
                trx,
            );
        });
        await invalidateTenantResolution();
        return { deleted: true as const };
    }
}
