import testUtils from "@adonisjs/core/services/test_utils";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import { assertDevSeedAllowed, DevSeedInProductionError } from "#database/seed_modules/dev/dev_only_seeder";
import { DEV_SEEDERS } from "#database/seed_modules/dev/dev_seeder";
import FoundationSeeder from "#database/seed_modules/dev/foundation_seeder";
import { SYSTEM_SEEDERS } from "#database/seed_modules/system/system_seeder";
import MainSeeder, { shouldRunDevSeeders } from "#database/seeders/main_seeder";

/**
 * SYSTEM vs LOCAL-DEV seed split. A production-planned `MainSeeder` run must write only the system
 * reference set (currencies, plans, provinces) — no tenants, users, or platform operators — and be
 * safe to re-run on every deploy without drifting row counts or clobbering console-edited plans.
 *
 * Setup wipes the control-plane + reference tables (CASCADE takes every tenant row with them); the
 * suite-level hook then restores the reserved test tenant (and its `IRR` currency + `starter` plan)
 * before each test, so "zero demo data" is asserted as "only the reserved test tenant".
 */
const DEMO_SLUGS = ["aurora", "mehr", "kasra"];

async function count(table: string, where?: (q: ReturnType<typeof db.from>) => void): Promise<number> {
    const query = db.from(table);
    if (where) where(query);
    const rows = (await query.count("* as count")) as Array<{ count: string | number }>;
    return Number(rows[0]?.count ?? 0);
}

async function snapshot(): Promise<Record<string, number>> {
    return {
        currencies: await count("currencies"),
        plans: await count("plans"),
        regions: await count("regions"),
        region_translations: await count("region_translations"),
        tenants: await count("tenants"),
        users: await count("users"),
        platform_users: await count("platform_users"),
    };
}

async function runProductionSeed(): Promise<MainSeeder> {
    const seeder = new MainSeeder(db.connection("postgres_admin"));
    seeder.nodeEnvironment = "production";
    await seeder.run();
    return seeder;
}

test.group("Seeders — system vs dev split", (group) => {
    group.each.setup(async () => {
        const cleanup = await testUtils.db().truncate();
        await db.rawQuery(
            'TRUNCATE TABLE "tenants", "plans", "currencies", "regions", "region_translations", "platform_users" RESTART IDENTITY CASCADE',
        );
        return cleanup;
    });

    /**
     * Reference tables survive truncation for every other spec — leave them fully seeded. The setup's
     * CASCADE from `platform_users` also empties the support starter rows, which the seed writes once per
     * `starter_seed_version`; back to 0, the seed adds them again.
     */
    group.teardown(async () => {
        await db.from("support_business_calendar").where("id", 1).update({ starter_seed_version: 0 });
        await runProductionSeed();
    });

    test("a production run executes only the system seeders", async ({ assert }) => {
        const seeder = await runProductionSeed();
        assert.deepEqual(
            seeder.executed,
            SYSTEM_SEEDERS.map((s) => s.name),
        );
        for (const Dev of DEV_SEEDERS) assert.notInclude(seeder.executed, Dev.name);
    });

    test("a production run seeds reference data and no tenants, users, or operators", async ({ assert }) => {
        const before = await snapshot();
        await runProductionSeed();
        const after = await snapshot();

        const planKeys = (await db.from("plans").select("key")).map((row) => String(row.key)).sort();
        assert.includeMembers(planKeys, ["growth", "scale", "starter"]);
        assert.isAtLeast(await count("currencies", (q) => q.whereIn("code", ["IRR", "IRT"])), 2);
        assert.equal(await count("regions", (q) => q.where("country_code", "IR").whereNull("parent_id")), 31);

        assert.equal(after.tenants, before.tenants, "system seed must not create tenants");
        assert.equal(after.users, before.users, "system seed must not create users");
        assert.equal(after.platform_users, 0, "system seed must not create platform operators");
        assert.equal(await count("tenants", (q) => q.whereIn("slug", DEMO_SLUGS)), 0);
    });

    test("the system seed is idempotent — a second run leaves every row count unchanged", async ({ assert }) => {
        await runProductionSeed();
        const first = await snapshot();
        await runProductionSeed();
        assert.deepEqual(await snapshot(), first);
    });

    test("re-seeding never overwrites console-edited plan fields or adds a second default", async ({ assert }) => {
        await runProductionSeed();
        await db.from("plans").update({ is_default: false });
        await db.from("plans").where("key", "growth").update({ is_default: true, name: "Growth Pro", monthly_price: 123_450 });
        await db.from("plans").where("key", "scale").update({ monthly_price: 0 });

        await runProductionSeed();

        const growth = await db.from("plans").where("key", "growth").firstOrFail();
        assert.equal(growth.name, "Growth Pro");
        assert.equal(Number(growth.monthly_price), 123_450);
        assert.isTrue(Boolean(growth.is_default));
        assert.equal(await count("plans", (q) => q.where("is_default", true)), 1);

        const scale = await db.from("plans").where("key", "scale").firstOrFail();
        assert.isAbove(Number(scale.monthly_price), 0, "a zero price is still backfilled with the placeholder");
    });

    test("db:seed:system seeds only reference data and is safe to repeat", async ({ assert }) => {
        const { default: ace } = await import("@adonisjs/core/services/ace");
        const before = await snapshot();
        (await ace.exec("db:seed:system", [])).assertSucceeded();
        const first = await snapshot();
        (await ace.exec("db:seed:system", [])).assertSucceeded();

        assert.deepEqual(await snapshot(), first);
        assert.equal(first.tenants, before.tenants);
        assert.equal(first.users, before.users);
        assert.equal(first.platform_users, 0);
        assert.equal(await count("regions", (q) => q.where("country_code", "IR").whereNull("parent_id")), 31);
    });

    test("development and test runs add the dev seeders; production never does", ({ assert }) => {
        assert.isTrue(shouldRunDevSeeders("development"));
        assert.isTrue(shouldRunDevSeeders("test"));
        assert.isFalse(shouldRunDevSeeders("production"));
        assert.isFalse(shouldRunDevSeeders("staging"));
    });

    test("dev seeders refuse to run under NODE_ENV=production", ({ assert }) => {
        assert.throws(() => assertDevSeedAllowed("DemoTenantsSeeder", "production"), DevSeedInProductionError);
        assert.doesNotThrow(() => assertDevSeedAllowed("DemoTenantsSeeder", "development"));
        assert.throws(() => assertDevSeedAllowed("BulkDatasetSeeder", "production", false), DevSeedInProductionError);
        assert.doesNotThrow(
            () => assertDevSeedAllowed("BulkDatasetSeeder", "production", true),
            "staging's per-run Volta opt-in",
        );
        assert.doesNotThrow(() => assertDevSeedAllowed("DemoTenantsSeeder", "test"));
        for (const Dev of [...DEV_SEEDERS, FoundationSeeder]) {
            assert.deepEqual(Dev.environment, ["development", "test"], `${Dev.name} must declare the dev env guard`);
        }
    });
});
