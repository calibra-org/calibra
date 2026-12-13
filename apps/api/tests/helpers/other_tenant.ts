import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";

import { invalidateTenantResolution } from "#services/platform/tenant_cache";

/** A second active tenant (reserved id) for isolation checks, created on the BYPASSRLS connection. */
export const OTHER_TENANT_ID = 100_091;
export const OTHER_TENANT_SLUG = "other-shop";

export async function ensureOtherTenant(): Promise<void> {
    const admin = db.connection("postgres_admin");
    const now = DateTime.utc().toSQL()!;
    const plan = await admin.from("plans").where("key", "starter").firstOrFail();
    await admin
        .table("tenants")
        .insert({
            id: OTHER_TENANT_ID,
            slug: OTHER_TENANT_SLUG,
            name: "Other Shop",
            status: "active",
            plan_id: Number(plan.id),
            db_tier: "shared",
            template_key: "bazaar",
            currency_code: "IRR",
            primary_locale: "fa",
            created_at: now,
            updated_at: now,
        })
        .onConflict("id")
        .merge(["slug", "name", "template_key", "status"]);
    await invalidateTenantResolution();
}

export async function dropOtherTenant(): Promise<void> {
    const admin = db.connection("postgres_admin");
    await admin.from("media").where("tenant_id", OTHER_TENANT_ID).delete();
    await admin.from("tenants").where("id", OTHER_TENANT_ID).delete();
    await invalidateTenantResolution();
}
