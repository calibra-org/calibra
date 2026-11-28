import type { HttpContext } from "@adonisjs/core/http";
import db from "@adonisjs/lucid/services/db";

import { PlatformError } from "#exceptions/platform_error";
import { HealthScoreService } from "#services/platform/health_score_service";
import { PlatformAudit } from "#services/platform/platform_audit";

/** Manual recomputes are allowed once per this many seconds per shop. */
const RECOMPUTE_COOLDOWN_SECONDS = 30;

async function liveTenant(id: string | number) {
    const tenant = await db.connection("postgres_admin").from("tenants").where("id", id).whereNull("deleted_at").first();
    if (!tenant) throw new PlatformError(404, "E_TENANT_NOT_FOUND", "Tenant not found");
    return tenant;
}

/**
 * Shop health (spec §4.7): the latest snapshot with its per-signal breakdown and 30 days of history,
 * and an on-demand recompute (rate-limited to one per 30s per shop via `health_computed_at`, so it
 * holds across API replicas without a lock). Guarded by `platformAuth`.
 */
export default class PlatformHealthController {
    /** GET /tenants/:id/health */
    async show(ctx: HttpContext) {
        const tenant = await liveTenant(ctx.params.id);
        return { data: await new HealthScoreService().present(Number(tenant.id)) };
    }

    /** POST /tenants/:id/health/recompute — synchronous compute + snapshot. */
    async recompute(ctx: HttpContext) {
        const tenant = await liveTenant(ctx.params.id);
        const last = tenant.health_computed_at ? new Date(tenant.health_computed_at).getTime() : 0;
        if (Date.now() - last < RECOMPUTE_COOLDOWN_SECONDS * 1000) {
            throw new PlatformError(409, "E_BUSY", "Health was just recomputed — try again in a few seconds");
        }
        const service = new HealthScoreService();
        const result = await service.recompute(Number(tenant.id));
        await PlatformAudit.record(ctx, {
            action: "tenant.health_recompute",
            entityKind: "tenant",
            entityId: Number(tenant.id),
            tenantId: Number(tenant.id),
            payload: { score: result?.score ?? null, band: result?.band ?? "unknown" },
        });
        return { data: await service.present(Number(tenant.id)) };
    }
}
