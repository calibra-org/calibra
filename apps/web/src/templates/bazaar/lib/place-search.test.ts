import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { indexPlaces, popularCities, searchPlaces } from "./place-search";

const provinces = [
    { id: 1, code: "IR-24", name: "تهران", cities: ["تهران", "تهرانسر", "ری"].map((name, i) => ({ id: 10 + i, name })) },
    { id: 2, code: "IR-31", name: "البرز", cities: ["کرج", "ماهدشت"].map((name, i) => ({ id: 20 + i, name })) },
    { id: 3, code: "IR-15", name: "کرمان", cities: ["کرمان", "کرجو"].map((name, i) => ({ id: 30 + i, name })) },
];
const index = indexPlaces(provinces);
const names = (query: string) => searchPlaces(index, query).map((place) => place.key);

describe("place search", () => {
    it("puts the exact city first, its province next, longer names after", () => {
        assert.deepEqual(names("تهران"), ["c10", "p1", "c11"]);
    });

    it("puts a province capital ahead of small towns that start the same", () => {
        assert.deepEqual(names("کر"), ["c20", "c30", "c31", "p3"]);
    });

    it("reads Arabic letters as Persian ones, and finds nothing for a blank query", () => {
        assert.deepEqual(names("كرج")[0], "c20");
        assert.deepEqual(names("  "), []);
    });

    it("offers the capitals of the largest provinces, skipping absent ones", () => {
        assert.deepEqual(
            popularCities(provinces).map((city) => city.name),
            ["تهران", "کرج"],
        );
    });
});
