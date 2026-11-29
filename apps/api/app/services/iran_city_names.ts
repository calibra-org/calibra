import { normalizeIranText } from "#services/iran_text_normalize";

/**
 * Rules for the bundled Iran cities dataset (`database/data/iran_cities.json`), shared by the
 * build script that regenerates it, the system seeder that loads it, the data-repair migration and
 * the dataset's unit test — so all four agree on what a "zone" and a "duplicate" are.
 */

/** One city of the bundled dataset. `seq` is the stable code suffix (`IR-NN-<seq3>`), never reused. */
export interface IranCityEntry {
    seq: number;
    fa: string;
    en: string | null;
}

/** One province block of the bundled dataset; `capital` names the city the picker lists first. */
export interface IranCitiesBlock {
    provinceCode: string;
    capital: string;
    cities: IranCityEntry[];
}

/** Trailing ASCII, Persian (U+06F0–U+06F9) or Arabic-Indic (U+0660–U+0669) digits. */
const TRAILING_DIGITS = /[0-9۰-۹٠-٩]+$/;

/**
 * Whether a city name is a numbered municipal zone (`اهواز3`, `تبریز8`) rather than a city — the
 * upstream dataset lists a big city's districts as `<city><n>`. Such rows never belong in the
 * address book's city picker.
 */
export function isNumberedZoneName(name: string): boolean {
    return TRAILING_DIGITS.test(name.trim());
}

/** The base city of a numbered zone name (`اهواز3` → `اهواز`), or the trimmed name itself. */
export function zoneBaseName(name: string): string {
    return name.trim().replace(TRAILING_DIGITS, "").trim();
}

/**
 * The key two spellings of the same city collapse to: {@link normalizeIranText} plus alef-madda
 * folding (`آ` → `ا`), with every space / ZWNJ removed first (so a leading `شهر ` stays part of the
 * name: `شهر صدرا` and `شهرصدرا` are one city), so `خرم آباد`, `خرم‌آباد` and `خرماباد` are one city.
 * Used for duplicate detection only — never shown.
 */
export function cityDedupeKey(name: string): string {
    return normalizeIranText(name.replace(/[\s\u200C]+/g, "")).replaceAll("آ", "ا");
}

/**
 * Bundled entries that are a neighbourhood of a bigger city rather than a city of their own, and the
 * city they fold into. Like numbered zones they are dropped from the dataset, and the
 * `collapse_iran_city_zones` migration re-points their references to `into` before deleting them.
 */
export const IRAN_CITY_MERGES: ReadonlyArray<{ provinceCode: string; from: string; into: string }> = [
    /** Tajrish: a neighbourhood of northern Tehran (district 1), absorbed into the city decades ago. */
    { provinceCode: "IR-24", from: "تجریش", into: "تهران" },
];

/** Code of a city row: the province code plus the zero-padded stable sequence. */
export function cityRegionCode(provinceCode: string, seq: number): string {
    return `${provinceCode}-${String(seq).padStart(3, "0")}`;
}

/** Persian collation for city names (also orders Latin names sensibly when English names exist). */
export const cityNameCollator = new Intl.Collator("fa");
