import { describe, expect, it } from "vitest";

import { deriveAttributeCode, finishAttributeCode, slugify, typeAttributeCode } from "./slugify";

/** The rule `apps/api/app/validators/catalog/attribute_validator.ts` holds a code to. */
const API_CODE = /^(?!pa_)[a-z0-9][a-z0-9-]*$/;
const NONE: ReadonlySet<string> = new Set();

describe("deriveAttributeCode", () => {
    it.each([
        ["رنگ", "rang"],
        ["سایز", "size"],
        ["جنس پارچه", "jens-parche"],
        ["حافظهٔ داخلی", "hafeze-dakheli"],
        ["بسته‌بندی", "baste-bandi"],
        ["وزن (گرم)", "vazn-garm"],
        ["سایز ۴۲", "size-42"],
        ["كيفيت", "keyfiat"],
        ["آستین", "astin"],
        ["یخچال", "yakhchal"],
        ["راه", "rah"],
        ["ایران", "iran"],
        ["RAM گوشی", "ram-gushi"],
        ["Écran", "ecran"],
        ["pa_color", "pa-color"],
        ["  - Color -  ", "color"],
    ])("%s → %s", (name, code) => {
        expect(deriveAttributeCode(name, NONE)).toBe(code);
    });

    it.each(["نوع پوست و مو", "مؤثر", "شیء", "عایق‌بندی", "قرآن", "مسئول", "ۀ", "x".repeat(300), "رنگ ".repeat(80)])(
        "always gives the API a code it takes: %s",
        (name) => {
            const code = deriveAttributeCode(name, NONE);
            expect(code).toMatch(API_CODE);
            expect(code.length).toBeLessThanOrEqual(100);
        },
    );

    it.each(["", "   ", "!؟،", "🎨", "颜色"])("gives nothing when there is nothing to derive from: %j", (name) => {
        expect(deriveAttributeCode(name, NONE)).toBe("");
    });

    it("numbers a code another attribute holds", () => {
        expect(deriveAttributeCode("رنگ", new Set(["rang"]))).toBe("rang-2");
        expect(deriveAttributeCode("رنگ", new Set(["rang", "rang-2", "rang-3"]))).toBe("rang-4");
    });

    it("keeps a numbered code within the limit", () => {
        const long = "x".repeat(100);
        const code = deriveAttributeCode(long, new Set([long]));
        expect(code).toBe(`${"x".repeat(98)}-2`);
    });
});

describe("typing a code by hand", () => {
    it("lets a dash be typed between two words and drops it at the end on save", () => {
        expect(typeAttributeCode("screen-")).toBe("screen-");
        expect(typeAttributeCode("screen-size")).toBe("screen-size");
        expect(finishAttributeCode("screen-")).toBe("screen");
    });

    it("turns Persian letters into Latin ones instead of dropping them", () => {
        expect(typeAttributeCode("رنگ")).toBe("rang");
    });
});

describe("slugify", () => {
    it("keeps Persian text, which the other taxonomies' addresses use", () => {
        expect(slugify("کفش ورزشی")).toBe("کفش-ورزشی");
    });
});
