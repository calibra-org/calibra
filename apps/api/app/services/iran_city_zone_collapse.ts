import type { QueryClientContract } from "@adonisjs/lucid/types/database";

import { cityDedupeKey, IRAN_CITY_MERGES, isNumberedZoneName, zoneBaseName } from "#services/iran_city_names";

/** One city row folded into another, with how many references moved. */
export interface CollapsedCity {
    fromId: number;
    fromCode: string;
    fromName: string;
    intoId: number;
    intoCode: string;
    intoName: string;
    /** `table.column` → rows re-pointed (only non-zero entries). */
    references: Record<string, number>;
}

interface CityRow {
    id: number;
    parentId: number;
    code: string;
    name: string;
}

/**
 * Folds the Iran city `regions` rows the dataset no longer lists — numbered municipal zones
 * (`اهواز3` → `اهواز`) and the neighbourhoods in `IRAN_CITY_MERGES` (`تجریش` → `تهران`) — into
 * their city, then deletes them. The system seeder never deletes, so this is how the removal reaches
 * a live database.
 *
 * For each folded row:
 *
 *   1. every foreign key that references `regions.id` (discovered from `pg_constraint`, so a table
 *      added later is covered too; `region_translations` is left to its `ON DELETE CASCADE`) is
 *      re-pointed at the surviving city — `customer_addresses.city_id` / `region_id`, `carts`,
 *      `order_addresses`, `tax_rates`, child `regions`, …;
 *   2. a customer address that pointed at the zone gets its `city` display text set to the city's
 *      name (order snapshots are left as written — they are the record of what was shipped);
 *   3. `shipping_zone_locations` rows of type `state` that name the zone's code are moved to the
 *      city's code (dropped when the zone already lists the city);
 *   4. the row is deleted.
 *
 * A zone whose base city isn't seeded is left alone (nothing to fold into). Idempotent: once the
 * rows are gone a re-run finds nothing. Runs on the migration's (RLS-bypassing) connection, so it
 * reaches every tenant's addresses.
 */
export async function collapseIranCityZones(client: QueryClientContract): Promise<CollapsedCity[]> {
    const rows = (
        await client.rawQuery(
            `SELECT r.id, r.parent_id, r.code, t.name
               FROM regions r
               JOIN region_translations t ON t.region_id = r.id AND t.locale = 'fa'
              WHERE r.country_code = 'IR' AND r.parent_id IS NOT NULL`,
        )
    ).rows as Array<{ id: string | number; parent_id: string | number; code: string; name: string }>;
    const cities: CityRow[] = rows.map((row) => ({
        id: Number(row.id),
        parentId: Number(row.parent_id),
        code: row.code,
        name: row.name,
    }));

    const merges = new Map(IRAN_CITY_MERGES.map((merge) => [`${merge.provinceCode}|${cityDedupeKey(merge.from)}`, merge.into]));

    const pairs: Array<{ from: CityRow; into: CityRow }> = [];
    for (const city of cities) {
        const provinceCode = city.code.slice(0, 5);
        let target: string | undefined;
        if (isNumberedZoneName(city.name)) target = zoneBaseName(city.name);
        else target = merges.get(`${provinceCode}|${cityDedupeKey(city.name)}`);
        if (target === undefined) continue;
        const targetKey = cityDedupeKey(target);
        const into = cities.find(
            (candidate) =>
                candidate.parentId === city.parentId &&
                candidate.id !== city.id &&
                !isNumberedZoneName(candidate.name) &&
                cityDedupeKey(candidate.name) === targetKey,
        );
        if (into) pairs.push({ from: city, into });
    }
    if (pairs.length === 0) return [];

    const foreignKeys = (
        await client.rawQuery(
            `SELECT c.conrelid::regclass::text AS table_name, a.attname AS column_name
               FROM pg_constraint c
               JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
              WHERE c.contype = 'f' AND c.confrelid = 'regions'::regclass
                AND c.conrelid <> 'region_translations'::regclass
              ORDER BY 1, 2`,
        )
    ).rows as Array<{ table_name: string; column_name: string }>;
    const hasZoneLocations = Boolean(
        (await client.rawQuery(`SELECT to_regclass('shipping_zone_locations') AS name`)).rows[0]?.name,
    );

    const collapsed: CollapsedCity[] = [];
    for (const { from, into } of pairs) {
        const references: Record<string, number> = {};
        const count = (key: string, result: { rowCount?: number | null }) => {
            const moved = Number(result.rowCount ?? 0);
            if (moved > 0) references[key] = (references[key] ?? 0) + moved;
        };

        count(
            "customer_addresses.city (text)",
            await client.rawQuery(`UPDATE customer_addresses SET city = ? WHERE city_id = ? AND city IS DISTINCT FROM ?`, [
                into.name,
                from.id,
                into.name,
            ]),
        );
        for (const fk of foreignKeys) {
            count(
                `${fk.table_name}.${fk.column_name}`,
                await client.rawQuery(`UPDATE ${fk.table_name} SET "${fk.column_name}" = ? WHERE "${fk.column_name}" = ?`, [
                    into.id,
                    from.id,
                ]),
            );
        }
        if (hasZoneLocations) {
            count(
                "shipping_zone_locations.code (duplicate dropped)",
                await client.rawQuery(
                    `DELETE FROM shipping_zone_locations a
                      WHERE a.type = 'state' AND a.code = ?
                        AND EXISTS (SELECT 1 FROM shipping_zone_locations b
                                     WHERE b.zone_id = a.zone_id AND b.type = 'state' AND b.code = ?)`,
                    [from.code, into.code],
                ),
            );
            count(
                "shipping_zone_locations.code",
                await client.rawQuery(`UPDATE shipping_zone_locations SET code = ? WHERE type = 'state' AND code = ?`, [
                    into.code,
                    from.code,
                ]),
            );
        }
        await client.rawQuery(`DELETE FROM regions WHERE id = ?`, [from.id]);

        collapsed.push({
            fromId: from.id,
            fromCode: from.code,
            fromName: from.name,
            intoId: into.id,
            intoCode: into.code,
            intoName: into.name,
            references,
        });
    }
    return collapsed;
}
