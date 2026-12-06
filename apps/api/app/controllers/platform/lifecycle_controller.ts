import type { HttpContext } from "@adonisjs/core/http";
import db from "@adonisjs/lucid/services/db";

import { PlatformError } from "#exceptions/platform_error";
import { TenantLifecycleService } from "#services/platform/tenant_lifecycle_service";
import { presentTenantDetail } from "#services/platform/tenant_presenter";
import {
    type ImpersonationRow,
    type LifecycleEventRow,
    toImpersonationEvent,
    toLifecycleEvent,
} from "#transformers/platform/lifecycle_transformer";
import {
    archiveTenantValidator,
    maintenanceValidator,
    pageValidator,
    restoreTenantValidator,
    suspendTenantValidator,
    unarchiveTenantValidator,
} from "#validators/platform/lifecycle_validator";

function admin() {
    return db.connection("postgres_admin");
}

async function assertTenant(id: number): Promise<void> {
    const exists = await admin().from("tenants").where("id", id).whereNull("deleted_at").first();
    if (!exists) throw new PlatformError(404, "E_TENANT_NOT_FOUND", "Tenant not found");
}

/** `{ data, meta }` envelope matching the TableView pagination meta the console already reads. */
function paginate<T>(data: T[], page: number, limit: number, total: number) {
    return { data, meta: { page, limit, total, lastPage: Math.max(1, Math.ceil(total / limit)) } };
}

/**
 * Shop lifecycle endpoints (suspend / restore / archive / unarchive / maintenance) plus the read-only
 * lifecycle timeline and impersonation history. Thin: every transition goes through
 * `TenantLifecycleService`, which audits and evicts the tenant-resolution cache. Guarded by
 * `platformAuth`; global `postgres_admin` reads.
 */
export default class PlatformLifecycleController {
    async suspend(ctx: HttpContext) {
        const p = await ctx.request.validateUsing(suspendTenantValidator);
        return this.apply(ctx, { action: "suspend", reasonCode: p.reason_code, reason: p.reason });
    }

    async restore(ctx: HttpContext) {
        const p = await ctx.request.validateUsing(restoreTenantValidator);
        return this.apply(ctx, { action: "restore", reason: p.reason });
    }

    async archive(ctx: HttpContext) {
        const p = await ctx.request.validateUsing(archiveTenantValidator);
        return this.apply(ctx, {
            action: "archive",
            reasonCode: p.reason_code,
            reason: p.reason,
            confirmSlug: p.confirm_slug,
            voidOpenInvoices: p.void_open_invoices,
        });
    }

    async unarchive(ctx: HttpContext) {
        const p = await ctx.request.validateUsing(unarchiveTenantValidator);
        return this.apply(ctx, { action: "unarchive", reason: p.reason });
    }

    async maintenance(ctx: HttpContext) {
        const p = await ctx.request.validateUsing(maintenanceValidator);
        return this.apply(ctx, { action: "maintenance", enabled: p.enabled, message: p.message, until: p.until });
    }

    private async apply(ctx: HttpContext, command: Parameters<TenantLifecycleService["transition"]>[2]) {
        const id = Number(ctx.params.id);
        await new TenantLifecycleService().transition(ctx, id, command);
        return { data: await presentTenantDetail(id) };
    }

    /** Lifecycle timeline, newest first. */
    async events(ctx: HttpContext) {
        const id = Number(ctx.params.id);
        const { page = 1, limit = 25 } = await pageValidator.validate(ctx.request.qs());
        await assertTenant(id);
        const total = Number(
            (await admin().from("tenant_lifecycle_events").where("tenant_id", id).count("* as n").first())?.n ?? 0,
        );
        const rows = (await admin()
            .from("tenant_lifecycle_events as e")
            .leftJoin("platform_users as u", "u.id", "e.actor_platform_user_id")
            .where("e.tenant_id", id)
            .orderBy("e.occurred_at", "desc")
            .orderBy("e.id", "desc")
            .offset((page - 1) * limit)
            .limit(limit)
            .select("e.*", "u.id as actor_id", "u.name as actor_name")) as LifecycleEventRow[];
        return paginate(rows.map(toLifecycleEvent), page, limit, total);
    }

    /** Impersonation ("log in as") history for the Access tab, newest first. */
    async impersonations(ctx: HttpContext) {
        const id = Number(ctx.params.id);
        const { page = 1, limit = 25 } = await pageValidator.validate(ctx.request.qs());
        await assertTenant(id);
        const total = Number(
            (await admin().from("tenant_impersonation_events").where("tenant_id", id).count("* as n").first())?.n ?? 0,
        );
        const rows = (await admin()
            .from("tenant_impersonation_events as i")
            .leftJoin("platform_users as p", "p.id", "i.platform_user_id")
            .leftJoin("users as t", "t.id", "i.target_user_id")
            .leftJoin("accounts as ta", "ta.id", "t.account_id")
            .leftJoin("deleted_admins as dt", "dt.user_id", "i.target_user_id")
            .where("i.tenant_id", id)
            .orderBy("i.started_at", "desc")
            .orderBy("i.id", "desc")
            .offset((page - 1) * limit)
            .limit(limit)
            .select(
                "i.id",
                "i.reason",
                "i.ip_address",
                "i.started_at",
                "i.ended_at",
                "p.id as operator_id",
                "p.name as operator_name",
                admin().raw("coalesce(t.id, dt.user_id) as target_id"),
                admin().raw("coalesce(ta.email, t.email, dt.email) as target_email"),
            )) as ImpersonationRow[];
        return paginate(rows.map(toImpersonationEvent), page, limit, total);
    }
}
