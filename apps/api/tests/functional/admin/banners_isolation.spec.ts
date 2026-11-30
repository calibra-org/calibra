import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import Banner from "#models/banner";
import { bootstrapRoles } from "#services/db_roles";
import { listBanners } from "#services/merchandising/banner_service";
import { runWithTenant } from "#services/tenant_context";
import env from "#start/env";

/**
 * Database-level proof that `banners` / `banner_translations` are tenant-isolated under the runtime
 * role `calibra_app` (NOBYPASSRLS) — the production posture the superuser HTTP suite cannot reach.
 */
const APP_CONNECTION = "banners_isolation_app";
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
            template_key: "bazaar",
            currency_code: "IRR",
            primary_locale: "fa",
            created_at: now,
            updated_at: now,
        })
        .onConflict("id")
        .ignore();
}

async function seedBanner(tenantId: number, now: string): Promise<number> {
    const su = db.connection();
    const [banner] = (await su
        .table("banners")
        .insert({ tenant_id: tenantId, placement: "home_hero", position: 0, is_active: true, created_at: now, updated_at: now })
        .returning("id")) as Array<{ id: number }>;
    await su
        .table("banner_translations")
        .insert({
            tenant_id: tenantId,
            banner_id: banner!.id,
            locale: "fa",
            alt: `t${tenantId}`,
            created_at: now,
            updated_at: now,
        });
    return Number(banner!.id);
}

function asTenant<T>(tenantId: number, fn: () => Promise<T>): Promise<T> {
    return db.connection(APP_CONNECTION).transaction(async (trx) => {
        await trx.rawQuery("SELECT set_config('app.current_tenant', ?, true)", [String(tenantId)]);
        return runWithTenant(BigInt(tenantId), trx, fn);
    });
}

test.group("Banners tenant isolation (calibra_app)", (group) => {
    let aId: number;
    let bId: number;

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
        await seedTenant(TENANT_A, "banners-a", now);
        await seedTenant(TENANT_B, "banners-b", now);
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
            await db.connection().from("banners").whereIn("tenant_id", [TENANT_A, TENANT_B]).delete();
            await db.connection().from("tenants").whereIn("id", [TENANT_A, TENANT_B]).delete();
        };
    });

    group.each.setup(async () => {
        await db.connection().from("banners").whereIn("tenant_id", [TENANT_A, TENANT_B]).delete();
        const now = DateTime.utc().toSQL()!;
        aId = await seedBanner(TENANT_A, now);
        bId = await seedBanner(TENANT_B, now);
    });

    test("a shop reads only its own banners and copy", async ({ assert }) => {
        const rows = await asTenant(TENANT_A, () => listBanners("home_hero"));
        assert.deepEqual(
            rows.map((row) => Number(row.id)),
            [aId],
        );
        assert.equal(rows[0]!.translations[0]!.alt, `t${TENANT_A}`);
        const foreign = await asTenant(TENANT_A, () => Banner.query().where("id", bId).first());
        assert.isNull(foreign);
    });

    test("a shop cannot write a row into another shop", async ({ assert }) => {
        await assert.rejects(() =>
            asTenant(TENANT_A, () =>
                Banner.create({ tenantId: TENANT_B, placement: "home_hero", position: 1, isActive: true } as Partial<Banner>),
            ),
        );
        const updated = await asTenant(TENANT_A, () => Banner.query().where("id", bId).update({ is_active: false }));
        assert.equal(Number((updated as unknown as number[])[0] ?? 0), 0);
        const b = await db.connection().from("banners").where("id", bId).firstOrFail();
        assert.isTrue(b.is_active);
    });
});
