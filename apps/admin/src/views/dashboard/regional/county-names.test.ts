import { describe, expect, it } from "vitest";

import { countyKey, countyLabel } from "./county-names";

describe("countyLabel", () => {
    it("shows the Persian name under fa", () => {
        expect(countyLabel({ fa: "اراک", en: "Arak" }, "fa")).toBe("اراک");
    });

    it("prefers the API-supplied English name", () => {
        expect(countyLabel({ fa: "اراک", en: "Arak City" }, "en")).toBe("Arak City");
    });

    it("falls back to the transliteration table when the API has no English name", () => {
        expect(countyLabel({ fa: "اراک", en: null }, "en")).toBe("Arak");
    });

    it.each([
        ["آذر شهر", "Azarshahr"],
        ["قایم شهر", "Qaem Shahr"],
        ["اسلام آبادغرب", "Eslamabad-e Gharb"],
        ["شهرستان تبریز", "Tabriz"],
    ])("folds spelling variant %s", (fa, en) => {
        expect(countyLabel({ fa }, "en")).toBe(en);
    });

    it("keeps the Persian name for an unknown county", () => {
        expect(countyLabel({ fa: "ناشناخته", en: null }, "en")).toBe("ناشناخته");
    });
});

describe("countyKey", () => {
    it("matches the same county across spacing and hamza variants", () => {
        expect(countyKey("بوئین زهرا")).toBe(countyKey("بویین‌زهرا"));
    });
});
