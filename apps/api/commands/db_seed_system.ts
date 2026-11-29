import { BaseCommand, flags } from "@adonisjs/core/ace";
import type { CommandOptions } from "@adonisjs/core/types/ace";

/**
 * Runs ONLY the SYSTEM seed set (`database/seed_modules/system/*` — currencies, plans, provinces) in
 * one transaction, in any `NODE_ENV`. This is the production bootstrap + deploy-hook entry point:
 * idempotent, creates no tenants / users / operators, and never overwrites console-edited plan
 * values. `node ace db:seed` runs the same set first and adds the dev set outside production.
 *
 *   node ace db:seed:system                 # on postgres_admin (default)
 */
export default class DbSeedSystem extends BaseCommand {
    static commandName = "db:seed:system";
    static description = "Seed the system reference data (currencies, plans, regions) — safe in production and on every deploy.";

    static options: CommandOptions = {
        startApp: true,
    };

    @flags.string({ description: "Database connection. Default: postgres_admin (seeding bypasses RLS).", alias: "c" })
    declare connection?: string;

    async run() {
        const { default: db } = await import("@adonisjs/lucid/services/db");
        const { default: SystemSeeder, SYSTEM_SEEDERS } = await import("#database/seed_modules/system/system_seeder");

        const connectionName = this.connection ?? "postgres_admin";
        if (!db.manager.has(connectionName)) {
            this.logger.error(`Unknown database connection "${connectionName}"`);
            this.exitCode = 1;
            return;
        }
        await db.connection(connectionName).transaction(async (trx) => {
            await new SystemSeeder(trx).run();
        });
        this.logger.success(`System seed complete on "${connectionName}": ${SYSTEM_SEEDERS.map((s) => s.name).join(", ")}`);
    }
}
