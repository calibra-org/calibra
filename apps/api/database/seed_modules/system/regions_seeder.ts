import { BaseSeeder } from "@adonisjs/lucid/seeders";
import { DateTime } from "luxon";

import Region from "#models/region";

/**
 * SYSTEM seed — Iran's 31 ISO-3166-2:IR provinces and their fa/en translations. Required in every
 * environment: `regions` / `region_translations` are global (no `tenant_id`, outside RLS) and back
 * address validation, the store-address `store_state` setting, shipping-zone locations, and the
 * regional insights map. Idempotent (`updateOrCreateMany` + `onConflict.merge()`), safe on every
 * deploy; reference data is code-owned, so a re-seed refreshes names from this list.
 */
export default class RegionsSeeder extends BaseSeeder {
    async run() {
        const regionsByCode = await this.seedRegions();
        await this.seedRegionTranslations(regionsByCode);
    }

    private async seedRegions(): Promise<Map<string, Region>> {
        const rows = IRAN_REGIONS.map((region, index) => ({
            countryCode: "IR",
            code: region.code,
            ordering: index + 1,
            attributes: {},
        }));

        await Region.updateOrCreateMany(["countryCode", "code"], rows, { client: this.client });

        const regions = await Region.query({ client: this.client }).where("country_code", "IR").whereNull("parent_id");
        const byCode = new Map<string, Region>();
        for (const region of regions) byCode.set(region.code, region);
        return byCode;
    }

    private async seedRegionTranslations(regionsByCode: Map<string, Region>): Promise<void> {
        const now = DateTime.utc().toSQL();
        const translations: Array<{
            region_id: bigint | number;
            locale: string;
            name: string;
            created_at: string | null;
            updated_at: string | null;
        }> = [];

        for (const region of IRAN_REGIONS) {
            const row = regionsByCode.get(region.code);
            if (!row) continue;
            translations.push(
                { region_id: row.id, locale: "fa", name: region.fa, created_at: now, updated_at: now },
                { region_id: row.id, locale: "en", name: region.en, created_at: now, updated_at: now },
            );
        }

        await this.client
            .table("region_translations")
            .insert(translations)
            .onConflict(["region_id", "locale"])
            .merge(["name", "updated_at"]);
    }
}

interface IranRegion {
    code: string;
    fa: string;
    en: string;
}

/**
 * ISO-3166-2:IR — the authoritative numeric subdivision codes for Iran's 31 provinces, ordered by
 * code. Persian and English names are paired so the translation seeder can spread one row per
 * locale without re-iterating the list.
 *
 * Source: ISO Online Browsing Platform, code list for IR (https://www.iso.org/obp/ui/#iso:code:3166:IR).
 */
const IRAN_REGIONS: IranRegion[] = [
    { code: "IR-01", fa: "مرکزی", en: "Markazi" },
    { code: "IR-02", fa: "گیلان", en: "Gilan" },
    { code: "IR-03", fa: "مازندران", en: "Mazandaran" },
    { code: "IR-04", fa: "آذربایجان شرقی", en: "East Azerbaijan" },
    { code: "IR-05", fa: "آذربایجان غربی", en: "West Azerbaijan" },
    { code: "IR-06", fa: "کرمانشاه", en: "Kermanshah" },
    { code: "IR-07", fa: "خوزستان", en: "Khuzestan" },
    { code: "IR-08", fa: "فارس", en: "Fars" },
    { code: "IR-09", fa: "کرمان", en: "Kerman" },
    { code: "IR-10", fa: "خراسان رضوی", en: "Razavi Khorasan" },
    { code: "IR-11", fa: "اصفهان", en: "Isfahan" },
    { code: "IR-12", fa: "سیستان و بلوچستان", en: "Sistan and Baluchestan" },
    { code: "IR-13", fa: "کردستان", en: "Kurdistan" },
    { code: "IR-14", fa: "همدان", en: "Hamadan" },
    { code: "IR-15", fa: "چهارمحال و بختیاری", en: "Chaharmahal and Bakhtiari" },
    { code: "IR-16", fa: "لرستان", en: "Lorestan" },
    { code: "IR-17", fa: "ایلام", en: "Ilam" },
    { code: "IR-18", fa: "کهگیلویه و بویراحمد", en: "Kohgiluyeh and Boyer-Ahmad" },
    { code: "IR-19", fa: "بوشهر", en: "Bushehr" },
    { code: "IR-20", fa: "زنجان", en: "Zanjan" },
    { code: "IR-21", fa: "سمنان", en: "Semnan" },
    { code: "IR-22", fa: "یزد", en: "Yazd" },
    { code: "IR-23", fa: "هرمزگان", en: "Hormozgan" },
    { code: "IR-24", fa: "تهران", en: "Tehran" },
    { code: "IR-25", fa: "اردبیل", en: "Ardabil" },
    { code: "IR-26", fa: "قم", en: "Qom" },
    { code: "IR-27", fa: "قزوین", en: "Qazvin" },
    { code: "IR-28", fa: "گلستان", en: "Golestan" },
    { code: "IR-29", fa: "خراسان شمالی", en: "North Khorasan" },
    { code: "IR-30", fa: "خراسان جنوبی", en: "South Khorasan" },
    { code: "IR-31", fa: "البرز", en: "Alborz" },
];
