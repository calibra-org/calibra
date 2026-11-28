import db from "@adonisjs/lucid/services/db";
import type { ApiClient } from "@japa/api-client";

import PlatformUser from "#models/platform_user";
import { truncatePhase03Tables } from "#tests/helpers/db";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

/**
 * Shared fixtures for the control-plane specs. Platform tables are global (no RLS) and several
 * survive truncation (`tenants`, `plans`, `tenant_domains`, `platform_users`), so each spec cleans
 * up its own rows by the `cp-` prefix via {@link resetPlatformFixtures}.
 */
export function admin() {
    return db.connection("postgres_admin");
}

let nonce = 0;
/** Unique `cp-` prefixed slug/key — the cleanup sweeps `cp-%`. */
export function uid(): string {
    nonce += 1;
    return `cp-${nonce}-${Date.now().toString(36)}`;
}

/** Create the fixture operator and return a fresh `pat_` bearer. */
export async function operatorToken(client: ApiClient): Promise<string> {
    await PlatformUser.firstOrCreate(
        { email: "ops@calibra.dev" },
        { email: "ops@calibra.dev", passwordHash: "Passw0rd1!", name: "Ops", role: "owner" },
    );
    const login = await client.post("/api/v1/platform/auth/login").json({ email: "ops@calibra.dev", password: "Passw0rd1!" });
    return login.body().data.token.value as string;
}

/** Provision a `cp-` shop through the API and return its full 201 body `data`. */
export async function provisionShop(
    client: ApiClient,
    pat: string,
    slug: string,
    extra: Record<string, unknown> = {},
): Promise<Record<string, any>> {
    const res = await client
        .post("/api/v1/platform/tenants")
        .header("Authorization", `Bearer ${pat}`)
        .json({
            slug,
            name: `Shop ${slug}`,
            plan_key: "starter",
            currency_code: "IRR",
            owner_email: `${slug}@owner.test`,
            ...extra,
        });
    res.assertStatus(201);
    return res.body().data;
}

/**
 * Insert a priced `cp-` plan straight into the catalogue and return its id (prices in Rial minor
 * units). Billing specs need non-zero prices; the shared test `starter` plan is free.
 */
export async function createPricedPlan(
    overrides: Partial<{ key: string; monthly_price: number; yearly_price: number; setup_fee: number; trial_days: number }> = {},
): Promise<{ id: number; key: string }> {
    const key = overrides.key ?? uid();
    const rows = await admin()
        .table("plans")
        .insert({
            key,
            name: `Plan ${key}`,
            db_tier: "shared",
            is_default: false,
            limits: JSON.stringify({}),
            monthly_price: overrides.monthly_price ?? 15_000_000,
            yearly_price: overrides.yearly_price ?? 150_000_000,
            setup_fee: overrides.setup_fee ?? 0,
            trial_days: overrides.trial_days ?? 0,
            created_at: new Date(),
            updated_at: new Date(),
        })
        .returning(["id"]);
    return { id: Number(rows[0].id), key };
}

/**
 * A free `cp-` plan's key. Billing specs provision on it so no first-period invoice muddies their
 * numbering / balances — the shared `starter` plan may carry seeded placeholder prices.
 */
export async function freePlanKey(): Promise<string> {
    return (await createPricedPlan({ monthly_price: 0, yearly_price: 0 })).key;
}

/**
 * Reset the control-plane slate: users (CASCADE), operators, impersonation rows, custom domains,
 * and every `cp-` tenant / plan. `extraTables` lets later milestones add their own global tables.
 */
export async function resetPlatformFixtures(extraTables: string[] = []): Promise<void> {
    await truncatePhase03Tables();
    for (const table of extraTables) {
        await admin().rawQuery(`DELETE FROM "${table}"`);
    }
    await admin().from("platform_audit_log").delete();
    await admin().from("billing_settings").delete();
    await admin().from("payments").delete();
    await admin().from("invoices").delete();
    await admin().from("platform_users").delete();
    await admin().from("tenant_impersonation_events").delete();
    await admin().from("tenant_domains").where("kind", "custom").delete();
    await admin().from("tenants").whereILike("slug", "cp-%").delete();
    await admin().from("plans").whereILike("key", "cp-%").delete();
    await admin().from("tenants").where("id", TEST_TENANT_ID).update({ status: "active" });
}
