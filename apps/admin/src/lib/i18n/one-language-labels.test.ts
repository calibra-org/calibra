import { describe, expect, it } from "vitest";

import en from "../../../messages/en.json";
import fa from "../../../messages/fa.json";

/**
 * Admin forms edit shop content one language at a time (`docs/localized-content.md`), so no label
 * names a language: «عنوان», never «عنوان (فارسی)» beside «عنوان (انگلیسی)». The code side is
 * guarded by the `raayti/one-language-fields` lint rule; this guards the message catalogs.
 */

/** Every leaf string with its dotted key. */
function leaves(node: unknown, prefix = ""): Array<[string, string]> {
    if (typeof node === "string") return [[prefix, node]];
    if (node === null || typeof node !== "object") return [];
    return Object.entries(node as Record<string, unknown>).flatMap(([key, value]) =>
        leaves(value, prefix === "" ? key : `${prefix}.${key}`),
    );
}

/** A field label that names its language: «عنوان (انگلیسی)», «توضیح کوتاه (فارسی)», «عنوان فارسی». */
const FA_LANGUAGE_LABEL = [/\((?:فارسی|انگلیسی)\)\s*$/, /^(?:عنوان|توضیح|نام|نامک|متن)(?: کوتاه)? (?:فارسی|انگلیسی)$/];
const EN_LANGUAGE_LABEL = [/\((?:Persian|English)\)\s*$/, /^(?:Persian|English) (?:title|name|description|note|slug)$/i];
/** A message key for one language of a content field: `titleEn`, `descriptionFa`, `seoEnTitle`. */
const LANGUAGE_KEY = [
    /(?:^|\.)(?:title|name|description|summary|slug|label|note|body|subtitle|caption)(?:Fa|En)$/,
    /(?:^|\.)[a-z][A-Za-z]*(?:Fa|En)(?:Title|Description|Name)$/,
];

describe("one-language labels", () => {
    it.each([
        ["fa", fa, FA_LANGUAGE_LABEL],
        ["en", en, EN_LANGUAGE_LABEL],
    ] as const)("%s.json has no per-language field label", (_name, catalog, patterns) => {
        const offenders = leaves(catalog).filter(([, value]) => patterns.some((pattern) => pattern.test(value)));
        expect(offenders).toEqual([]);
    });

    it.each([
        ["fa", fa],
        ["en", en],
    ] as const)("%s.json has no language-suffixed content key", (_name, catalog) => {
        const offenders = leaves(catalog)
            .map(([key]) => key)
            .filter((key) => LANGUAGE_KEY.some((pattern) => pattern.test(key)));
        expect(offenders).toEqual([]);
    });

    it("the patterns catch the labels this guards against", () => {
        expect(FA_LANGUAGE_LABEL.some((pattern) => pattern.test("عنوان (انگلیسی)"))).toBe(true);
        expect(FA_LANGUAGE_LABEL.some((pattern) => pattern.test("توضیح کوتاه (فارسی)"))).toBe(true);
        expect(FA_LANGUAGE_LABEL.some((pattern) => pattern.test("عنوان فارسی"))).toBe(true);
        expect(EN_LANGUAGE_LABEL.some((pattern) => pattern.test("Title (English)"))).toBe(true);
        expect(LANGUAGE_KEY.some((pattern) => pattern.test("Pages.settings.titleEn"))).toBe(true);
        expect(LANGUAGE_KEY.some((pattern) => pattern.test("Pages.seo.seoFaTitle"))).toBe(true);
        expect(LANGUAGE_KEY.some((pattern) => pattern.test("Products.export.headerEn"))).toBe(false);
    });
});
