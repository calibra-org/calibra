import { BaseSeeder } from "@adonisjs/lucid/seeders";
import { DateTime } from "luxon";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import Region from "#models/region";
import {
    cityDedupeKey,
    cityRegionCode,
    type IranCitiesBlock,
    type IranCityEntry,
    isNumberedZoneName,
} from "#services/iran_city_names";
import { normalizeIranText } from "#services/iran_text_normalize";

/** Absolute path of the bundled dataset. */
export const IRAN_CITIES_DATASET_PATH = resolve(import.meta.dirname, "../../data/iran_cities.json");

/** Reads the bundled Iran cities dataset. */
export function loadIranCitiesDataset(): IranCitiesBlock[] {
    return JSON.parse(readFileSync(IRAN_CITIES_DATASET_PATH, "utf8")) as IranCitiesBlock[];
}

/**
 * The cities of one block the seeder actually writes: numbered municipal zones (`اهواز3`) and
 * second spellings of a city already listed are skipped with a warning, so a bad dataset rebuild
 * can't put zones back in the picker. The dataset's unit test keeps the file itself clean.
 */
export function seedableCities(block: IranCitiesBlock, warn: (message: string) => void = console.warn): IranCityEntry[] {
    const seen = new Set<string>();
    const cities: IranCityEntry[] = [];
    for (const city of block.cities) {
        if (isNumberedZoneName(city.fa)) {
            warn(`Skipping ${block.provinceCode} "${city.fa}" — a numbered municipal zone, not a city`);
            continue;
        }
        const key = cityDedupeKey(city.fa);
        if (seen.has(key)) {
            warn(`Skipping ${block.provinceCode} "${city.fa}" — duplicate of a city already listed`);
            continue;
        }
        seen.add(key);
        cities.push(city);
    }
    return cities;
}

/**
 * Iranian cities seeded as child `regions` rows under each province. Source dataset is bundled at
 * `database/data/iran_cities.json` (built by `scripts/build-iran-cities-data.ts` from
 * sajaddp/list-of-cities-in-Iran + Wikidata English names; see `iran_cities.ATTRIBUTION.md`).
 * Every city carries:
 *
 *   - `country_code = 'IR'`
 *   - `parent_id   = <province region.id>`
 *   - `code        = 'IR-<NN>-<seq3>'` where `<seq3>` is the city's stable `seq` from the dataset
 *                    (zero-padded to 3 chars). Codes never move or get reused, so a dataset rebuild
 *                    can't silently re-point `customer_addresses.city_id` at a different city.
 *   - `ordering`   — the province capital first (0), then the Persian-collated position.
 *   - `attributes.normalizedName` — the `normalizeIranText(fa)` key used at query time to
 *                    bucket `order_addresses.city` snapshot text into the matching city Region;
 *                    `attributes.capital` is `true` on the province capital.
 *
 * Idempotent: every write is `updateOrCreate` / `onConflict.merge()`. Re-running the seeder with the
 * same dataset produces the same row set. It never deletes: a city dropped from the dataset is
 * removed by a migration that first re-points its references (see
 * `1750012300000_collapse_iran_city_zones.ts`).
 *
 * SYSTEM reference data, part of `SYSTEM_SEEDERS`: the address book's province → city picker
 * (`GET /storefront/regions/:id/cities`, `customer_addresses.city_id`) reads these rows. Counties
 * still resolve from the bundled JSON via `iran_county_resolver`.
 */
export default class IranCitiesSeeder extends BaseSeeder {
    async run() {
        const blocks = loadIranCitiesDataset();

        const provincesByCode = await this.loadProvinceLookup();

        const cityRegionRows: Array<{
            countryCode: string;
            code: string;
            parentId: number | bigint;
            ordering: number;
            attributes: Record<string, unknown>;
        }> = [];

        const translationRows: Array<{ code: string; fa: string; en: string | null }> = [];

        for (const block of blocks) {
            const province = provincesByCode.get(block.provinceCode);
            if (!province) {
                console.warn(`Skipping ${block.provinceCode} — province region not found`);
                continue;
            }

            seedableCities(block).forEach((city, index) => {
                const code = cityRegionCode(block.provinceCode, city.seq);
                const capital = city.fa === block.capital;
                const normalizedName = normalizeIranText(city.fa);

                cityRegionRows.push({
                    countryCode: "IR",
                    code,
                    parentId: province.id,
                    ordering: capital ? 0 : index + 1,
                    attributes: capital ? { normalizedName, capital: true } : { normalizedName },
                });

                translationRows.push({ code, fa: city.fa, en: city.en });
            });
        }

        await Region.updateOrCreateMany(["countryCode", "code"], cityRegionRows, { client: this.client });

        const inserted = await Region.query({ client: this.client }).where("country_code", "IR").whereNotNull("parent_id");

        const byCode = new Map<string, Region>();
        for (const region of inserted) byCode.set(region.code, region);

        const now = DateTime.utc().toSQL();
        const translations: Array<{
            region_id: bigint | number;
            locale: string;
            name: string;
            created_at: string | null;
            updated_at: string | null;
        }> = [];

        for (const row of translationRows) {
            const region = byCode.get(row.code);
            if (!region) continue;
            translations.push({
                region_id: region.id,
                locale: "fa",
                name: row.fa,
                created_at: now,
                updated_at: now,
            });
            if (row.en !== null && row.en.length > 0) {
                translations.push({
                    region_id: region.id,
                    locale: "en",
                    name: row.en,
                    created_at: now,
                    updated_at: now,
                });
            }
        }

        if (translations.length > 0) {
            await this.client
                .table("region_translations")
                .insert(translations)
                .onConflict(["region_id", "locale"])
                .merge(["name", "updated_at"]);
        }

        const provinceCount = new Set(cityRegionRows.map((r) => r.code.slice(0, 5))).size;
        console.log(`Seeded ${cityRegionRows.length} cities under ${provinceCount} provinces`);
    }

    private async loadProvinceLookup(): Promise<Map<string, Region>> {
        const provinces = await Region.query({ client: this.client }).where("country_code", "IR").whereNull("parent_id");

        const byCode = new Map<string, Region>();
        for (const province of provinces) byCode.set(province.code, province);
        return byCode;
    }
}
