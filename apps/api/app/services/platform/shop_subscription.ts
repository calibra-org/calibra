import db from "@adonisjs/lucid/services/db";

import { toIsoDate } from "#services/platform/billing_dates";
import { pauseOf, type PauseStamp } from "#services/platform/tenant_lifecycle_service";

export interface ShopSubscription {
    status: string | null;
    plan_name: string | null;
    billing_cycle: string | null;
    trial_ends_at: string | null;
    current_period_end: string | null;
    /** Why the system closed the storefront; `null` when it is open or an operator closed it by hand. */
    paused_reason: PauseStamp["reason"] | null;
}

/**
 * One shop's subscription in brief. Subscriptions are control-plane rows, so this reads on
 * `postgres_admin` with the shop as an explicit filter: pass the request's own tenant.
 */
export async function shopSubscription(tenantId: bigint | number | string): Promise<ShopSubscription> {
    const admin = db.connection("postgres_admin");
    const [tenant, sub] = await Promise.all([
        admin.from("tenants").where("id", String(tenantId)).select("attributes", "maintenance_mode").first(),
        admin
            .from("subscriptions as s")
            .join("plans as p", "p.id", "s.plan_id")
            .where("s.tenant_id", String(tenantId))
            .select("s.status", "s.billing_cycle", "s.trial_ends_at", "s.current_period_end", "p.name as plan_name")
            .first(),
    ]);
    return {
        status: sub?.status ?? null,
        plan_name: sub?.plan_name ?? null,
        billing_cycle: sub?.billing_cycle ?? null,
        trial_ends_at: toIsoDate(sub?.trial_ends_at),
        current_period_end: toIsoDate(sub?.current_period_end),
        paused_reason: (tenant?.maintenance_mode ? pauseOf(tenant.attributes) : null)?.reason ?? null,
    };
}
