import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import PaymentGateway from "#models/payment_gateway";
import { bootstrapRoles } from "#services/db_roles";
import { ReorderMismatchError, reorderSiblings } from "#services/reorder_service";
import { runWithTenant } from "#services/tenant_context";
import env from "#start/env";

/**
 * Proves the drag-and-drop reorder service is tenant-isolated under the runtime role `calibra_app`
 * (NOBYPASSRLS) — the production posture the superuser HTTP suite cannot reach. Tenant A's reorder
 * sees only A's gateways, rejects B's id, and never touches B's rows.
 */
const APP_CONNECTION = "reorder_isolation_app";
const TENANT_A = 900_031;
const TENANT_B = 900_032;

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

async function seedGateways(tenantId: number, codes: string[]): Promise<number[]> {
    const rows = await db
        .connection()
        .table("payment_gateways")
        .insert(codes.map((code, ordering) => ({ tenant_id: tenantId, code, ordering })))
        .returning("id");
    return (rows as Array<{ id: number }>).map((row) => Number(row.id));
}

/** Runs `fn` on the `calibra_app` connection with tenant `tenantId` set, like a real request. */
function asTenant<T>(tenantId: number, fn: () => Promise<T>): Promise<T> {
    return db.connection(APP_CONNECTION).transaction(async (trx) => {
        await trx.rawQuery("SELECT set_config('app.current_tenant', ?, true)", [String(tenantId)]);
        return runWithTenant(BigInt(tenantId), trx, fn);
    });
}

test.group("Reorder tenant isolation (calibra_app)", (group) => {
    let aIds: number[];
    let bIds: number[];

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
        await seedTenant(TENANT_A, "reorder-a", now);
        await seedTenant(TENANT_B, "reorder-b", now);
        await su.from("payment_gateways").whereIn("tenant_id", [TENANT_A, TENANT_B]).delete();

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
            await db.connection().from("payment_gateways").whereIn("tenant_id", [TENANT_A, TENANT_B]).delete();
            await db.connection().from("tenants").whereIn("id", [TENANT_A, TENANT_B]).delete();
        };
    });

    group.each.setup(async () => {
        await db.connection().from("payment_gateways").whereIn("tenant_id", [TENANT_A, TENANT_B]).delete();
        aIds = await seedGateways(TENANT_A, ["cod", "bank_transfer", "zarinpal"]);
        bIds = await seedGateways(TENANT_B, ["cod", "bank_transfer"]);
    });

    test("tenant A reorders only its own rows; tenant B's are untouched", async ({ assert }) => {
        const next = [...aIds].reverse();
        const result = await asTenant(TENANT_A, () =>
            reorderSiblings({ model: PaymentGateway, attribute: "ordering", ids: next }),
        );
        assert.isTrue(result.changed);
        assert.deepEqual(
            result.rows.map((row) => Number(row.id)),
            next,
        );

        const b = await db.connection().from("payment_gateways").whereIn("id", bIds).orderBy("id");
        assert.deepEqual(
            b.map((row) => row.ordering),
            [0, 1],
        );
    });

    test("tenant A cannot name tenant B's row", async ({ assert }) => {
        await assert.rejects(
            () =>
                asTenant(TENANT_A, () =>
                    reorderSiblings({ model: PaymentGateway, attribute: "ordering", ids: [...aIds, bIds[0]] }),
                ),
            ReorderMismatchError as never,
        );
        await assert.rejects(
            () => asTenant(TENANT_A, () => reorderSiblings({ model: PaymentGateway, attribute: "ordering", ids: bIds })),
            ReorderMismatchError as never,
        );
    });
});
