/**
 * Rebuilds `apps/api/database/data/iran_cities.json` — the dataset `system/iran_cities_seeder.ts`
 * loads into child `regions` rows (the address book's province → city picker).
 *
 * Sources (network at BUILD time only; the app never fetches them):
 *
 *   - sajaddp/list-of-cities-in-Iran (GPL-3.0) — the Persian city list per province + county.
 *     https://github.com/sajaddp/list-of-cities-in-Iran
 *   - Wikidata (CC0) — English names: items that are an instance of "city of Iran" (Q56557504),
 *     matched by Persian label within the same province.
 *
 * See `apps/api/database/data/iran_cities.ATTRIBUTION.md` for licences and the cleaning log.
 *
 * Merge rules (the bundled file is the base, so the build is stable and never drops a city):
 *
 *   1. Every existing city keeps its `seq` (the `IR-NN-<seq3>` code suffix that live
 *      `customer_addresses.city_id` rows point at). Numbered municipal zones (`اهواز3`) are dropped —
 *      as are the neighbourhoods in `IRAN_CITY_MERGES` — the `collapse_iran_city_zones` migration
 *      re-points their references first — and the spelling fixes in {@link RENAMES} are applied in place.
 *   2. Upstream cities missing from the bundle are cleaned ({@link cleanUpstreamName}) and appended
 *      with fresh `seq`s (max + 1 …). Zones, {@link EXCLUDED} entries and names that collide with an
 *      existing city ({@link cityDedupeKey}) are skipped; two new same-name cities of one province
 *      (different counties) are disambiguated as `name (county)`.
 *   3. `en` comes from Wikidata only when exactly one item of that province matches the Persian name;
 *      otherwise it stays `null` (the UI falls back to Persian). Never transliterated by hand.
 *   4. Cities are sorted with Persian collation; `capital` names the province capital.
 *
 * Usage:
 *   node --import=@poppinss/ts-exec apps/api/scripts/build-iran-cities-data.ts
 */

import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import {
    cityDedupeKey,
    cityNameCollator,
    type IranCitiesBlock,
    type IranCityEntry,
    IRAN_CITY_MERGES,
    isNumberedZoneName,
} from "#services/iran_city_names";

const SAJADDP_BASE = "https://raw.githubusercontent.com/sajaddp/list-of-cities-in-Iran/main/dist/json";
const WIKIDATA_SPARQL = "https://query.wikidata.org/sparql";

/** Wikidata query: every "city of Iran" with its fa/en labels and the province it sits in. */
const WIKIDATA_QUERY = `SELECT ?item ?fa ?en ?provinceFa WHERE {
  ?item wdt:P31 wd:Q56557504 .
  OPTIONAL { ?item rdfs:label ?fa . FILTER(LANG(?fa) = "fa") }
  OPTIONAL { ?item rdfs:label ?en . FILTER(LANG(?en) = "en") }
  OPTIONAL {
    ?item wdt:P131+ ?province .
    ?province rdfs:label ?provinceFa . FILTER(LANG(?provinceFa) = "fa")
    FILTER(STRSTARTS(?provinceFa, "استان"))
  }
}`;

/** Province capitals, keyed by the repo's province code (`regions_seeder.ts`). */
const CAPITALS: Record<string, string> = {
    "IR-01": "اراک",
    "IR-02": "رشت",
    "IR-03": "ساری",
    "IR-04": "تبریز",
    "IR-05": "ارومیه",
    "IR-06": "کرمانشاه",
    "IR-07": "اهواز",
    "IR-08": "شیراز",
    "IR-09": "کرمان",
    "IR-10": "مشهد",
    "IR-11": "اصفهان",
    "IR-12": "زاهدان",
    "IR-13": "سنندج",
    "IR-14": "همدان",
    "IR-15": "شهرکرد",
    "IR-16": "خرم آباد",
    "IR-17": "ایلام",
    "IR-18": "یاسوج",
    "IR-19": "بوشهر",
    "IR-20": "زنجان",
    "IR-21": "سمنان",
    "IR-22": "یزد",
    "IR-23": "بندر عباس",
    "IR-24": "تهران",
    "IR-25": "اردبیل",
    "IR-26": "قم",
    "IR-27": "قزوین",
    "IR-28": "گرگان",
    "IR-29": "بجنورد",
    "IR-30": "بیرجند",
    "IR-31": "کرج",
};

/** Spelling fixes for bundled names: the `-آباد` suffix lost its madda in the original build. */
const RENAMES: Record<string, string> = {
    خیراباد: "خیرآباد",
    قادراباد: "قادرآباد",
    شاهپوراباد: "شاهپورآباد",
    جعفراباد: "جعفرآباد",
    خسرواباد: "خسروآباد",
    سعیداباد: "سعیدآباد",
    فخراباد: "فخرآباد",
};

/** Upstream rows that are municipal districts, not cities (in addition to numbered zones). */
const EXCLUDED = new Set(["مشهد ثامن", "یزد_منطقه تاریخی"]);

interface SajaddpRow {
    id: number;
    name: string;
    province_id: number;
    county_id: number;
}

interface SparqlBinding {
    fa?: { value: string };
    en?: { value: string };
    provinceFa?: { value: string };
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
    const response = await fetch(url, init);
    if (!response.ok) throw new Error(`Failed to fetch ${url}: ${response.status}`);
    return (await response.json()) as T;
}

function provinceCode(sajaddpId: number): string {
    const ordinal = sajaddpId - 99;
    if (ordinal < 1 || ordinal > 31) throw new Error(`Unexpected sajaddp province id ${sajaddpId}`);
    return `IR-${String(ordinal).padStart(2, "0")}`;
}

/**
 * Normalizes an upstream name: Arabic ي/ك → Persian, whitespace collapsed, a stand-alone `اباد`
 * restored to `آباد`, a glued `آبادغرب` split, and `a/b` alternates reduced to the first name.
 */
function cleanUpstreamName(raw: string): string {
    let name = raw.replaceAll("ي", "ی").replaceAll("ك", "ک").replace(/‌*\s+‌*/g, " ").replace(/^‌+|‌+$/g, "").trim();
    if (name.includes("/")) name = name.split("/")[0].trim();
    name = name.replace(/(^| )اباد( |$)/g, "$1آباد$2");
    name = name.replace(/آبادغرب$/, "آباد غرب");
    return name;
}

/** A plausible English place name: Latin letters, spaces, apostrophes, hyphens, dots. */
const ENGLISH_NAME = /^\p{Script=Latin}[\p{Script=Latin}' .-]*$/u;

/**
 * Strips Wikidata disambiguators (`Sardasht, West Azerbaijan`, `Kerend (city)`); `null` for a
 * label that doesn't look like a place name (digits, vandalism, `CamelCase`, non-Latin script).
 */
function cleanEnglishLabel(label: string): string | null {
    const cleaned = label
        .replace(/\s*\(.*\)\s*$/, "")
        .replace(/,.*$/, "")
        .trim();
    return ENGLISH_NAME.test(cleaned) && !/\p{Ll}\p{Lu}/u.test(cleaned) ? cleaned : null;
}

function loadExisting(path: string): Map<string, IranCityEntry[]> {
    const raw = JSON.parse(readFileSync(path, "utf8")) as Array<{
        provinceCode: string;
        cities: Array<{ seq?: number; fa: string; en: string | null }>;
    }>;
    const byProvince = new Map<string, IranCityEntry[]>();
    for (const block of raw) {
        byProvince.set(
            block.provinceCode,
            block.cities.map((city, index) => ({ seq: city.seq ?? index + 1, fa: city.fa, en: city.en })),
        );
    }
    return byProvince;
}

async function main() {
    const outputPath = resolve(import.meta.dirname, "../database/data/iran_cities.json");
    const existing = loadExisting(outputPath);

    const provinces = await fetchJson<Array<{ id: number; name: string }>>(`${SAJADDP_BASE}/provinces.json`);
    const counties = await fetchJson<Array<{ id: number; name: string }>>(`${SAJADDP_BASE}/counties.json`);
    const upstream = await fetchJson<SajaddpRow[]>(`${SAJADDP_BASE}/cities-filtered.json`);
    const wikidata = await fetchJson<{ results: { bindings: SparqlBinding[] } }>(
        `${WIKIDATA_SPARQL}?query=${encodeURIComponent(WIKIDATA_QUERY)}`,
        { headers: { Accept: "application/sparql-results+json", "User-Agent": "calibra-dataset-build/1.0" } },
    );

    const countyName = new Map(counties.map((county) => [county.id, county.name.trim()]));
    const codeByProvinceName = new Map(provinces.map((p) => [p.name.trim(), provinceCode(p.id)]));

    const log: string[] = [];

    /** province code → dedupe key → distinct English labels. */
    const english = new Map<string, Map<string, Set<string>>>();
    for (const row of wikidata.results.bindings) {
        if (!row.fa || !row.en || !row.provinceFa) continue;
        const code = codeByProvinceName.get(row.provinceFa.value.replace(/^استان\s+/, "").trim());
        if (!code) continue;
        const keys = english.get(code) ?? new Map<string, Set<string>>();
        english.set(code, keys);
        const key = cityDedupeKey(row.fa.value);
        const labels = keys.get(key) ?? new Set<string>();
        keys.set(key, labels);
        const label = cleanEnglishLabel(row.en.value);
        if (label === null) log.push(`${code} reject English label ${JSON.stringify(row.en.value)} for ${row.fa.value}`);
        labels.add(label ?? "");
    }

    const output: IranCitiesBlock[] = [];
    let unmatchedEnglish = 0;

    for (let ordinal = 1; ordinal <= 31; ordinal++) {
        const code = `IR-${String(ordinal).padStart(2, "0")}`;
        const cities: IranCityEntry[] = [];
        const keys = new Set<string>();
        const merged = new Set(IRAN_CITY_MERGES.filter((m) => m.provinceCode === code).map((m) => cityDedupeKey(m.from)));

        for (const city of existing.get(code) ?? []) {
            if (isNumberedZoneName(city.fa)) {
                log.push(`${code} drop zone ${city.fa} (seq ${city.seq})`);
                continue;
            }
            if (merged.has(cityDedupeKey(city.fa))) {
                log.push(`${code} drop neighbourhood ${city.fa} (seq ${city.seq})`);
                continue;
            }
            const fa = RENAMES[city.fa] ?? city.fa;
            if (fa !== city.fa) log.push(`${code} rename ${city.fa} → ${fa}`);
            keys.add(cityDedupeKey(fa));
            cities.push({ seq: city.seq, fa, en: null });
        }

        const candidates = new Map<string, Array<{ fa: string; county: string }>>();
        for (const row of upstream) {
            if (provinceCode(row.province_id) !== code) continue;
            const fa = cleanUpstreamName(row.name);
            if (isNumberedZoneName(fa) || EXCLUDED.has(fa) || fa.includes("_")) {
                if (!isNumberedZoneName(fa)) log.push(`${code} skip district ${row.name}`);
                continue;
            }
            const key = cityDedupeKey(fa);
            if (keys.has(key) || merged.has(key)) continue;
            const list = candidates.get(key) ?? [];
            candidates.set(key, list);
            const county = countyName.get(row.county_id) ?? "";
            if (!list.some((entry) => entry.county === county)) list.push({ fa, county });
        }

        let nextSeq = cities.reduce((max, city) => Math.max(max, city.seq), 0) + 1;
        for (const list of candidates.values()) {
            const ambiguous = list.length > 1;
            for (const entry of list) {
                const fa = ambiguous ? `${entry.fa} (${entry.county})` : entry.fa;
                log.push(`${code} add ${fa} (seq ${nextSeq})`);
                cities.push({ seq: nextSeq, fa, en: null });
                nextSeq += 1;
            }
        }

        for (const city of cities) {
            const labels = english.get(code)?.get(cityDedupeKey(city.fa));
            const label = labels && labels.size === 1 ? [...labels][0] : "";
            if (label.length > 0) city.en = label;
            else unmatchedEnglish += 1;
        }

        cities.sort((a, b) => cityNameCollator.compare(a.fa, b.fa));
        const capital = CAPITALS[code];
        if (!cities.some((city) => city.fa === capital)) throw new Error(`${code}: capital ${capital} missing`);
        output.push({ provinceCode: code, capital, cities });
    }

    writeFileSync(outputPath, `${JSON.stringify(output, null, 2)}\n`, "utf8");

    const total = output.reduce((sum, block) => sum + block.cities.length, 0);
    process.stdout.write(`${log.join("\n")}\n`);
    process.stdout.write(
        `Wrote ${outputPath}\n${output.length} provinces, ${total} cities, ${unmatchedEnglish} without an English name.\n`,
    );
}

void main().catch((error) => {
    process.stderr.write(`build-iran-cities-data failed: ${String(error)}\n`);
    process.exitCode = 1;
});
