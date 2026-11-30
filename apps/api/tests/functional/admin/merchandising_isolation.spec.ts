import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import Collection from "#models/collection";
import Deal from "#models/deal";
import { bootstrapRoles } from "#services/db_roles";
import { listDeals } from "#services/merchandising/deal_admin_service";
import { runWithTenant } from "#services/tenant_context";
import env from "#start/env";

/**
 * Deals and collections are tenant-isolated under the runtime role `calibra_app` (NOBYPASSRLS) —
 * the production posture the superuser HTTP suite cannot reach: tenant A sees only its own rows,
 * and a deal counter update aimed at B's deal from A's context touches nothing.
 */
const APP_CONNECTION = "merchandising_isolation_app";
const TENANT_A = 900_041;
const TENANT_B = 900_042;

async function seedTenant(id: number, slug: string, now: string): Promise<void> {
    const su = db.connection();
    const plan = await su.from("plans").where("key", "starter").firstOrFail();
    await su
        .table("tenants")
        .insert({
            id,
            slug,
            name: slug,
            status: "active",
            plan_id: Number(plan.id),
            db_tier: "shared",
            template_key: "default",
            currency_code: "IRR",
            primary_locale: "fa",
            created_at: now,
            updated_at: now,
        })
        .onConflict("id")
        .ignore();
}

async function seedDeal(tenantId: number, now: DateTime): Promise<number> {
    const su = db.connection();
    const [product] = await su
        .table("products")
        .insert({
            tenant_id: tenantId,
            type: "simple",
            sku: `ISO-${tenantId}-${Date.now()}`,
            status: "publish",
            regular_price: 1_000_000,
        })
        .returning("id");
    const [deal] = await su
        .table("deals")
        .insert({
            tenant_id: tenantId,
            product_id: Number((product as { id: number }).id),
            deal_price: 500_000,
            starts_at: now.minus({ hours: 1 }).toSQL(),
            ends_at: now.plus({ hours: 1 }).toSQL(),
            quantity_cap: 5,
        })
        .returning("id");
    await su.table("collections").insert({ tenant_id: tenantId, slug: `iso-${tenantId}`, type: "manual" });
    return Number((deal as { id: number }).id);
}

function asTenant<T>(tenantId: number, fn: () => Promise<T>): Promise<T> {
    return db.connection(APP_CONNECTION).transaction(async (trx) => {
        await trx.rawQuery("SELECT set_config('app.current_tenant', ?, true)", [String(tenantId)]);
        return runWithTenant(BigInt(tenantId), trx, fn);
    });
}

async function cleanup(): Promise<void> {
    const su = db.connection();
    await su.from("collections").whereIn("tenant_id", [TENANT_A, TENANT_B]).delete();
    await su.from("deals").whereIn("tenant_id", [TENANT_A, TENANT_B]).delete();
    await su.from("products").whereIn("tenant_id", [TENANT_A, TENANT_B]).delete();
}

test.group("Merchandising tenant isolation (calibra_app)", (group) => {
    let aDeal: number;
    let bDeal: number;

    group.setup(async () => {
        const su = db.connection();
        await bootstrapRoles(su, {
            appUser: "calibra_app",
            appPassword: "calibra_app",
            adminUser: "calibra_admin",
            adminPassword: "calibra_admin",
        });
        const now = DateTime.utc().toSQL()!;
        await su
            .table("plans")
            .insert({ key: "starter", name: "Starter", db_tier: "shared", is_default: true, created_at: now, updated_at: now })
            .onConflict("key")
            .ignore();
        await seedTenant(TENANT_A, "merch-a", now);
        await seedTenant(TENANT_B, "merch-b", now);
        db.manager.add(APP_CONNECTION, {
            client: "pg",
            connection: {
                host: env.get("DB_HOST"),
                port: env.get("DB_PORT"),
                user: "calibra_app",
                password: "calibra_app",
                database: env.get("DB_DATABASE"),
            },
        });
        return async () => {
            await db.manager.close(APP_CONNECTION, true);
            await cleanup();
            await db.connection().from("tenants").whereIn("id", [TENANT_A, TENANT_B]).delete();
        };
    });

    group.each.setup(async () => {
        await cleanup();
        const now = DateTime.utc();
        aDeal = await seedDeal(TENANT_A, now);
        bDeal = await seedDeal(TENANT_B, now);
    });

    test("each tenant lists only its own deals and collections", async ({ assert }) => {
        const deals = await asTenant(TENANT_A, () => listDeals());
        assert.deepEqual(
            deals.map((d) => Number(d.id)),
            [aDeal],
        );
        const collections = await asTenant(TENANT_B, () => Collection.query());
        assert.deepEqual(
            collections.map((c) => c.slug),
            [`iso-${TENANT_B}`],
        );
        assert.isNull(await asTenant(TENANT_A, () => Deal.find(bDeal)));
    });

    test("a counter update aimed at another tenant's deal touches nothing", async ({ assert }) => {
        const result = await asTenant(TENANT_A, async () => {
            const { currentTrx } = await import("#services/tenant_context");
            return currentTrx().rawQuery("UPDATE deals SET quantity_sold = quantity_sold + 1 WHERE id = ? RETURNING id", [bDeal]);
        });
        assert.lengthOf(result.rows, 0);
        const row = await db.connection().from("deals").where("id", bDeal).firstOrFail();
        assert.equal(row.quantity_sold, 0);
    });
});
