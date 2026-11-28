import db from "@adonisjs/lucid/services/db";

import { PlatformError } from "#exceptions/platform_error";
import Tenant from "#models/tenant";
import FleetMetricsService from "#services/platform/fleet_metrics_service";
import { toTenantDetail } from "#transformers/platform/tenant_transformer";

/** Load a live (non-deleted) tenant with its plan + domains on the admin connection. */
export async function loadTenant(id: string | number): Promise<Tenant | null> {
    return Tenant.query({ client: db.connection("postgres_admin") })
        .where("id", id)
        .whereNull("deleted_at")
        .preload("plan")
        .preload("domains")
        .first();
}

/** Tenant detail wire shape (profile, lifecycle, domains, plan + usage) — shared by every endpoint that returns a shop. */
export async function presentTenantDetail(id: number) {
    const tenant = await loadTenant(id);
    if (!tenant) throw new PlatformError(404, "E_TENANT_NOT_FOUND", "Tenant not found");
    const usage = await new FleetMetricsService().tenantUsageCounters(id);
    return toTenantDetail(tenant, tenant.domains, usage);
}
