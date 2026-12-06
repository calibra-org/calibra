import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";

import type User from "#models/user";
import { type StaffMessage, setStaffMessageSink } from "#services/accounts/staff_delivery";
import { invalidateTenantResolution } from "#services/platform/tenant_cache";
import { createMember, type MemberInput } from "#tests/helpers/members";

/** Extra shops for the staff specs (ids clear of the other helpers' reserved ids). */
export const STAFF_SHOPS = {
    a: { id: 100_201, slug: "staff-shop-a", name: "Staff Shop A" },
    b: { id: 100_202, slug: "staff-shop-b", name: "Staff Shop B" },
} as const;

/** Creates (or revives) a shop row on `postgres_admin` and drops the tenant resolution cache. */
export async function ensureShop(shop: { id: number; slug: string; name: string }, status = "active"): Promise<number> {
    const admin = db.connection("postgres_admin");
    const now = DateTime.utc().toSQL()!;
    const plan = await admin.from("plans").where("key", "starter").firstOrFail();
    await admin
        .table("tenants")
        .insert({
            id: shop.id,
            slug: shop.slug,
            name: shop.name,
            status,
            plan_id: Number(plan.id),
            db_tier: "shared",
            template_key: "default",
            currency_code: "IRR",
            primary_locale: "fa",
            created_at: now,
            updated_at: now,
        })
        .onConflict("id")
        .merge(["slug", "name", "status"]);
    await admin.from("tenants").where("id", shop.id).update({ deleted_at: null });
    await invalidateTenantResolution();
    return shop.id;
}

/** Removes the extra shops and every row hanging off them. */
export async function dropStaffShops(): Promise<void> {
    const admin = db.connection("postgres_admin");
    const ids = Object.values(STAFF_SHOPS).map((shop) => shop.id);
    await admin.from("tenant_impersonation_events").whereIn("tenant_id", ids).delete();
    await admin.from("admin_audit_log").whereIn("tenant_id", ids).delete();
    await admin.from("users").whereIn("tenant_id", ids).delete();
    await admin.from("tenants").whereIn("id", ids).delete();
    await invalidateTenantResolution();
}

/** A membership in another shop for the same account as `member` (by its email). */
export async function joinShop(email: string, tenantId: number, role: MemberInput["role"] = "admin"): Promise<User> {
    return createMember({ email, tenantId, role });
}

/** Captures every staff message (codes, reset links, notices) until `restore()`. */
export function captureStaffMessages(): { messages: StaffMessage[]; restore: () => void; lastCode: (to: string) => string } {
    const messages: StaffMessage[] = [];
    const restore = setStaffMessageSink((message) => {
        messages.push(message);
    });
    const lastCode = (to: string) => {
        const hit = [...messages].reverse().find((m) => m.kind === "code" && m.to === to);
        if (!hit || hit.kind !== "code") throw new Error(`no staff code was sent to ${to}`);
        return hit.code;
    };
    return { messages, restore, lastCode };
}
