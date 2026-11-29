import app from "@adonisjs/core/services/app";
import { BaseSeeder } from "@adonisjs/lucid/seeders";

import { DEV_SEED_ENVIRONMENTS } from "#database/seed_modules/dev/dev_only_seeder";
import { DEV_SEEDERS } from "#database/seed_modules/dev/dev_seeder";
import { SYSTEM_SEEDERS } from "#database/seed_modules/system/system_seeder";

/**
 * Whether the LOCAL-DEV seed set runs for a given (normalised) node environment. Mirrors Lucid's own
 * `static environment` check on the dev seeders, plus an explicit production refusal.
 */
export function shouldRunDevSeeders(nodeEnvironment: string): boolean {
    return nodeEnvironment !== "production" && DEV_SEED_ENVIRONMENTS.includes(nodeEnvironment);
}

/**
 * The only seeder Lucid auto-discovers (`database/seeders/`), so `node ace db:seed
 * --connection=postgres_admin` does the right thing per `NODE_ENV`:
 *
 * - **always** the SYSTEM set (`database/seed_modules/system/*`) — currencies, plans, provinces;
 * - **only in development / test** the LOCAL-DEV set (`database/seed_modules/dev/*`) — the
 *   `platform@calibra.dev` operator and the aurora / mehr / kasra demo tenants.
 *
 * The seed modules live outside `database/seeders/` on purpose: Lucid scans that directory
 * recursively and would otherwise run every module on its own, alphabetically, before this one.
 * Production bootstrap uses `node ace db:seed:system` (system set only) instead.
 */
export default class MainSeeder extends BaseSeeder {
    /** Normalised node environment the run is planned for. Overridable so specs can plan a production run. */
    nodeEnvironment: string = app.nodeEnvironment;

    /** Class names of the seeders this run executed, in order. */
    readonly executed: string[] = [];

    async run() {
        for (const Seeder of SYSTEM_SEEDERS) {
            await new Seeder(this.client).run();
            this.executed.push(Seeder.name);
        }
        if (!shouldRunDevSeeders(this.nodeEnvironment)) return;
        for (const Seeder of DEV_SEEDERS) {
            await new Seeder(this.client).run();
            this.executed.push(Seeder.name);
        }
    }
}
