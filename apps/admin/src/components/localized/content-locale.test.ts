import { describe, expect, it } from "vitest";

import {
    contentDirection,
    displayLocalized,
    emptyLocalized,
    fromTranslations,
    localizedPatch,
    readLocalized,
    writeLocalized,
} from "./content-locale";
import { localizedRowText, withTranslation } from "./translation-rows";

const TITLE = { fa: "کفش", en: "Shoes" };

describe("content-locale", () => {
    it("reads one language with no fallback, so an input shows exactly what is stored", () => {
        expect(readLocalized(TITLE, "fa")).toBe("کفش");
        expect(readLocalized({ fa: "کفش" }, "en")).toBe("");
        expect(readLocalized({ fa: null }, "fa")).toBe("");
        expect(readLocalized(undefined, "fa")).toBe("");
    });

    it("writes one language and leaves every other one untouched", () => {
        const next = writeLocalized({ ...TITLE, de: "Schuhe" }, "fa", "کفش ورزشی");
        expect(next).toEqual({ fa: "کفش ورزشی", en: "Shoes", de: "Schuhe" });
    });

    it("displays a language, else the main one, else any stored text", () => {
        expect(displayLocalized(TITLE, "en", "fa")).toBe("Shoes");
        expect(displayLocalized({ fa: "کفش", en: "" }, "en", "fa")).toBe("کفش");
        expect(displayLocalized({ fa: "", en: "Shoes" }, "fa", "fa")).toBe("Shoes");
        expect(displayLocalized({}, "fa", "fa")).toBe("");
    });

    it("keeps every stored language when reading API translations", () => {
        const rows = [
            { locale: "fa", name: "کفش", description: null },
            { locale: "en", name: "Shoes", description: "Leather" },
        ];
        expect(fromTranslations(rows, "name")).toEqual(TITLE);
        expect(fromTranslations(rows, "description")).toEqual({ fa: "", en: "Leather" });
    });

    it("patches only the editing language, and nothing when it is unchanged", () => {
        expect(localizedPatch({ ...TITLE, fa: "کفش نو" }, "fa")).toEqual({ fa: "کفش نو" });
        expect(localizedPatch({ ...TITLE, fa: "کفش نو" }, "fa", TITLE)).toEqual({ fa: "کفش نو" });
        expect(localizedPatch({ fa: "کفش", en: "" }, "fa", TITLE)).toEqual({});
    });

    it("starts a new value with only the editing language", () => {
        expect(emptyLocalized("fa")).toEqual({ fa: "" });
    });

    it("knows the direction of right-to-left scripts", () => {
        expect(contentDirection("fa")).toBe("rtl");
        expect(contentDirection("ar-IQ")).toBe("rtl");
        expect(contentDirection("en")).toBe("ltr");
        expect(contentDirection("de")).toBe("ltr");
    });
});

describe("translation rows", () => {
    const row = {
        name: "Shoes",
        translations: [
            { locale: "fa", name: "کفش", slug: "kafsh", description: "چرم" },
            { locale: "en", name: "Shoes", slug: "shoes", description: null },
        ],
    };

    it("builds each language from its own translation, never from the resolved string", () => {
        expect(localizedRowText(row, "name", row.name)).toEqual({ fa: "کفش", en: "Shoes" });
        expect(localizedRowText({ translations: [{ locale: "fa", name: "کفش" }] }, "name", "کفش")).toEqual({
            fa: "کفش",
            en: "",
        });
    });

    it("falls back to the resolved string only for a row without translations", () => {
        expect(localizedRowText({}, "name", "کفش")).toEqual({ fa: "کفش", en: "کفش" });
    });

    it("patches one language's translation for an optimistic update", () => {
        const next = withTranslation(row, "fa", { name: "کفش ورزشی" });
        expect(next.translations).toEqual([
            { locale: "fa", name: "کفش ورزشی", slug: "kafsh", description: "چرم" },
            { locale: "en", name: "Shoes", slug: "shoes", description: null },
        ]);
        expect(withTranslation({ translations: [] }, "fa", { name: "نو" }).translations).toEqual([{ locale: "fa", name: "نو" }]);
    });
});
