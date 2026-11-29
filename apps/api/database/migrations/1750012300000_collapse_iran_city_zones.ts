import { BaseSchema } from "@adonisjs/lucid/schema";

import { collapseIranCityZones } from "#services/iran_city_zone_collapse";

/**
 * System-data repair: the bundled Iran cities dataset listed big cities' municipal zones as cities
 * (`اهواز1` … `اهواز8`, `تبریز1` … `تبریز8`, `شیراز1` … `شیراز8`, and the `سبزوار` / `بروجرد` /
 * `بوشهر` / `شهریار` / `بجنورد` / `بیرجند` zones — 37 rows) plus the Tehran neighbourhood `تجریش`.
 * The dataset no longer has them, but the system seeder never deletes, so this folds each one into
 * its city — every reference re-pointed, see `collapseIranCityZones` — and deletes it. Safe in
 * production and idempotent (a re-run finds nothing to fold). Existing city codes stay as they were.
 *
 * `down` is a no-op: the zones were never real cities and their references now point at the city.
 */
export default class extends BaseSchema {
    async up() {
        this.defer(async (db) => {
            const collapsed = await collapseIranCityZones(db);
            for (const row of collapsed) {
                const moved = Object.entries(row.references)
                    .map(([column, count]) => `${column}=${count}`)
                    .join(", ");
                console.log(
                    `Folded city ${row.fromCode} «${row.fromName}» into ${row.intoCode} «${row.intoName}»${moved ? ` (${moved})` : ""}`,
                );
            }
        });
    }

    async down() {}
}
