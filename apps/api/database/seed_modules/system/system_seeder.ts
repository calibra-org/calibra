import { BaseSeeder } from "@adonisjs/lucid/seeders";

import CurrenciesSeeder from "#database/seed_modules/system/currencies_seeder";
import IranCitiesSeeder from "#database/seed_modules/system/iran_cities_seeder";
import PlansSeeder from "#database/seed_modules/system/plans_seeder";
import RegionsSeeder from "#database/seed_modules/system/regions_seeder";
import SupportSeeder from "#database/seed_modules/system/support_seeder";

/**
 * The SYSTEM seed set, in run order: the reference / control-plane rows the app needs in EVERY
 * environment (production included) to boot and provision a tenant. Rules for anything added here:
 *
 * - idempotent upserts only — it re-runs on every deploy;
 * - never creates tenants, users, platform operators, or demo data;
 * - never overwrites a value an operator can edit in a console (see {@link PlansSeeder}).
 */
export const SYSTEM_SEEDERS = [CurrenciesSeeder, PlansSeeder, RegionsSeeder, IranCitiesSeeder, SupportSeeder] as const;

/**
 * Runs {@link SYSTEM_SEEDERS} in order. Reached from `MainSeeder` (every `db:seed`) and from
 * `node ace db:seed:system` (production bootstrap / deploy hook).
 */
export default class SystemSeeder extends BaseSeeder {
    async run() {
        for (const Seeder of SYSTEM_SEEDERS) await new Seeder(this.client).run();
    }
}
