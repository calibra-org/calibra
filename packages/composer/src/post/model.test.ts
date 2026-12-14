import { describe, expect, it } from "vitest";

import { BUTTON_ALIGNS, CODE_LANGUAGES, codeLanguageName, GALLERY_COLUMNS, isOneOf, oneOf, POST_DEFAULTS } from "./model";

describe("codeLanguageName", () => {
    it("labels every language but plain text, and nothing outside the list", () => {
        for (const language of CODE_LANGUAGES) {
            expect(codeLanguageName(language) === null).toBe(language === "plaintext");
        }
        expect(codeLanguageName("typescript")).toBe("TypeScript");
        expect(codeLanguageName("rust")).toBeNull();
        expect(codeLanguageName(null)).toBeNull();
    });
});

describe("isOneOf / oneOf", () => {
    it("tests membership by value, strings and numbers alike", () => {
        expect(isOneOf(BUTTON_ALIGNS, "center")).toBe(true);
        expect(isOneOf(BUTTON_ALIGNS, "left")).toBe(false);
        expect(isOneOf(GALLERY_COLUMNS, 2)).toBe(true);
        expect(isOneOf(GALLERY_COLUMNS, "2")).toBe(false);
        expect(isOneOf(GALLERY_COLUMNS, null)).toBe(false);
    });

    it("falls back for anything outside the enum", () => {
        expect(oneOf(BUTTON_ALIGNS, "end", POST_DEFAULTS.buttonAlign)).toBe("end");
        expect(oneOf(BUTTON_ALIGNS, "right", POST_DEFAULTS.buttonAlign)).toBe("start");
        expect(oneOf(BUTTON_ALIGNS, undefined, POST_DEFAULTS.buttonAlign)).toBe("start");
    });
});
