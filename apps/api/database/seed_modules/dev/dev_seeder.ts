import DemoTenantsSeeder from "#database/seed_modules/dev/demo_tenants_seeder";
import { DevOnlySeeder } from "#database/seed_modules/dev/dev_only_seeder";
import PlatformOperatorSeeder from "#database/seed_modules/dev/platform_operator_seeder";

/**
 * The LOCAL-DEV seed set, in run order: everything a spin needs to be usable out of the box but that
 * must never reach production — the known-password platform operator, the aurora / mehr / kasra demo
 * tenants with owners, admin rosters, bulk catalogs/customers/orders, and demo billing state.
 * Assumes the SYSTEM seed already ran.
 */
export const DEV_SEEDERS = [PlatformOperatorSeeder, DemoTenantsSeeder] as const;

/** Runs {@link DEV_SEEDERS} in order. Refuses to construct under `NODE_ENV=production`. */
export default class DevSeeder extends DevOnlySeeder {
    async run() {
        for (const Seeder of DEV_SEEDERS) await new Seeder(this.client).run();
    }
}
