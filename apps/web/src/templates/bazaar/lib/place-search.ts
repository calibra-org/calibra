import { foldSearchText } from "@raayti/links";

import type { ProvincePlaces } from "#/lib/data/public/shop";

import { matchesFolded } from "./option-search";

/** One thing the deliver-to picker lists: a city, a province to open, or "my city isn't listed" for a province. */
export type Place =
    | { kind: "city"; key: string; id: number; name: string; regionId: number; province: string }
    | { kind: "province"; key: string; id: number; name: string }
    | { kind: "unlisted"; key: string; regionId: number; province: string };

export type CityPlace = Extract<Place, { kind: "city" }>;

/** Provinces whose capitals are offered before anything is typed: the country's largest cities. */
const POPULAR_PROVINCES = ["IR-24", "IR-10", "IR-11", "IR-31", "IR-08", "IR-04", "IR-26", "IR-07"];

/** More matches than this are not worth scrolling through; another letter narrows them. */
const MAX_RESULTS = 40;

export function cityPlace(province: ProvincePlaces, city: { id: number; name: string }): CityPlace {
    return { kind: "city", key: `c${city.id}`, id: city.id, name: city.name, regionId: province.id, province: province.name };
}

export function provincePlace({ id, name }: ProvincePlaces): Extract<Place, { kind: "province" }> {
    return { kind: "province", key: `p${id}`, id, name };
}

/** The largest cities, in the order of {@link POPULAR_PROVINCES}. */
export function popularCities(provinces: readonly ProvincePlaces[]): CityPlace[] {
    return POPULAR_PROVINCES.flatMap((code) => {
        const province = provinces.find((entry) => entry.code === code);
        const capital = province?.cities[0];
        return province && capital ? [cityPlace(province, capital)] : [];
    });
}

/** Every place with its name folded once, so each keystroke only compares strings. */
export function indexPlaces(provinces: readonly ProvincePlaces[]): { place: Place; text: string; capital: boolean }[] {
    return provinces.flatMap((province) => [
        ...province.cities.map((city, index) => ({
            place: cityPlace(province, city),
            text: foldSearchText(city.name),
            capital: index === 0,
        })),
        { place: provincePlace(province), text: foldSearchText(province.name), capital: false },
    ]);
}

/**
 * The places a query finds, best first: the exact name, then names that start with it (province
 * capitals ahead of small towns), then the rest. A province comes right after cities of the same rank.
 */
export function searchPlaces(index: ReturnType<typeof indexPlaces>, query: string): Place[] {
    const wanted = foldSearchText(query);
    if (wanted === "") return [];
    const rank = ({ place, text, capital }: (typeof index)[number]) => {
        let score = 4;
        if (text === wanted) score = 0;
        else if (text.startsWith(wanted)) score = capital ? 1 : 2;
        return score * 2 + (place.kind === "province" ? 1 : 0);
    };
    return index
        .filter((entry) => matchesFolded(entry.text, wanted))
        .map((entry) => ({ place: entry.place, rank: rank(entry) }))
        .sort((a, b) => a.rank - b.rank)
        .slice(0, MAX_RESULTS)
        .map((entry) => entry.place);
}
