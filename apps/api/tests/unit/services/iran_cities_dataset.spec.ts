import { test } from "@japa/runner";

import { loadIranCitiesDataset, seedableCities } from "#database/seed_modules/system/iran_cities_seeder";
import { cityDedupeKey, cityNameCollator, IRAN_CITY_MERGES, isNumberedZoneName, zoneBaseName } from "#services/iran_city_names";

const dataset = loadIranCitiesDataset();

test.group("Iran cities dataset", () => {
    test("covers all 31 provinces, each with its capital", ({ assert }) => {
        assert.lengthOf(dataset, 31);
        assert.lengthOf(new Set(dataset.map((block) => block.provinceCode)), 31);
        for (const block of dataset) {
            assert.isTrue(
                block.cities.some((city) => city.fa === block.capital),
                `${block.provinceCode} is missing its capital ${block.capital}`,
            );
        }
    });

    test("has no digit-suffixed (municipal zone) names", ({ assert }) => {
        const zones = dataset.flatMap((block) =>
            block.cities.filter((city) => isNumberedZoneName(city.fa)).map((city) => `${block.provinceCode} ${city.fa}`),
        );
        assert.deepEqual(zones, []);
    });

    test("has no duplicate names per province after normalization", ({ assert }) => {
        const duplicates: string[] = [];
        for (const block of dataset) {
            const seen = new Map<string, string>();
            for (const city of block.cities) {
                const key = cityDedupeKey(city.fa);
                const first = seen.get(key);
                if (first !== undefined) duplicates.push(`${block.provinceCode} ${first} / ${city.fa}`);
                else seen.set(key, city.fa);
            }
        }
        assert.deepEqual(duplicates, []);
    });

    test("names are clean Persian: no Latin or digits, Arabic ي/ك, or stray whitespace", ({ assert }) => {
        const bad = dataset.flatMap((block) =>
            block.cities
                .filter(
                    (city) =>
                        /[A-Za-z0-9۰-۹٠-٩يك_]/.test(city.fa) ||
                        city.fa !== city.fa.trim() ||
                        /\s{2,}/.test(city.fa) ||
                        /^‌|‌$|‌\s|\s‌/.test(city.fa),
                )
                .map((city) => `${block.provinceCode} ${JSON.stringify(city.fa)}`),
        );
        assert.deepEqual(bad, []);
    });

    test("keeps the merged neighbourhoods out", ({ assert }) => {
        for (const merge of IRAN_CITY_MERGES) {
            const block = dataset.find((entry) => entry.provinceCode === merge.provinceCode);
            assert.isDefined(block);
            const names = block!.cities.map((city) => cityDedupeKey(city.fa));
            assert.notInclude(names, cityDedupeKey(merge.from));
            assert.include(names, cityDedupeKey(merge.into));
        }
    });

    test("sequences are unique per province and cities are in Persian collation order", ({ assert }) => {
        for (const block of dataset) {
            const seqs = block.cities.map((city) => city.seq);
            assert.lengthOf(new Set(seqs), seqs.length, `${block.provinceCode} reuses a seq`);
            assert.isTrue(seqs.every((seq) => Number.isInteger(seq) && seq >= 1 && seq <= 999));
            const names = block.cities.map((city) => city.fa);
            assert.deepEqual(names, [...names].sort(cityNameCollator.compare), `${block.provinceCode} is out of order`);
        }
    });

    test("English names, when present, are plain Latin place names", ({ assert }) => {
        const bad = dataset.flatMap((block) =>
            block.cities
                .filter((city) => city.en !== null && !/^\p{Script=Latin}[\p{Script=Latin}' .-]*$/u.test(city.en))
                .map((city) => `${block.provinceCode} ${city.fa}=${city.en}`),
        );
        assert.deepEqual(bad, []);
    });
});

test.group("Iran city name rules", () => {
    test("isNumberedZoneName spots ASCII, Persian and Arabic-Indic digit suffixes", ({ assert }) => {
        assert.isTrue(isNumberedZoneName("اهواز3"));
        assert.isTrue(isNumberedZoneName("تبریز۸"));
        assert.isTrue(isNumberedZoneName("شیراز٢ "));
        assert.isFalse(isNumberedZoneName("اهواز"));
        assert.isFalse(isNumberedZoneName("خرم آباد"));
    });

    test("zoneBaseName strips the zone number", ({ assert }) => {
        assert.equal(zoneBaseName("اهواز3"), "اهواز");
        assert.equal(zoneBaseName("خرم آباد2"), "خرم آباد");
        assert.equal(zoneBaseName("تهران"), "تهران");
    });

    test("cityDedupeKey folds spacing, ZWNJ, madda and Arabic letters, but keeps a leading شهر", ({ assert }) => {
        assert.equal(cityDedupeKey("خرم آباد"), cityDedupeKey("خرم‌آباد"));
        assert.equal(cityDedupeKey("خرم آباد"), cityDedupeKey("خرماباد"));
        assert.equal(cityDedupeKey("كرمان"), cityDedupeKey("کرمان"));
        assert.equal(cityDedupeKey("شهر صدرا"), cityDedupeKey("شهرصدرا"));
        assert.notEqual(cityDedupeKey("شهر صدرا"), cityDedupeKey("صدرا"));
    });

    test("seedableCities skips zones and duplicates with a warning", ({ assert }) => {
        const warnings: string[] = [];
        const cities = seedableCities(
            {
                provinceCode: "IR-07",
                capital: "اهواز",
                cities: [
                    { seq: 1, fa: "اهواز", en: "Ahvaz" },
                    { seq: 2, fa: "اهواز3", en: null },
                    { seq: 3, fa: "شهر صدرا", en: null },
                    { seq: 4, fa: "شهرصدرا", en: null },
                ],
            },
            (message) => warnings.push(message),
        );
        assert.deepEqual(
            cities.map((city) => city.seq),
            [1, 3],
        );
        assert.lengthOf(warnings, 2);
    });
});
