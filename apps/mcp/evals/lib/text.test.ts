import { describe, expect, it } from "vitest";

import { amountsIn, containsMoney, containsValue, mobilesIn, normalize } from "./text.ts";

describe("normalize", () => {
    it.each([
        ["۰۹۱۲۱۲۳۴۵۶۷", "09121234567"],
        ["٤٥", "45"],
        ["رضايي", "رضایی"],
        ["كيف", "کیف"],
        ["45,900,000", "45900000"],
        ["۴۵٬۹۰۰٬۰۰۰", "45900000"],
        ["۴۵٫۹", "45.9"],
        ["لپ‌تاپ", "لپ تاپ"],
    ])("%s → %s", (input, output) => {
        expect(normalize(input)).toBe(output);
    });
});

describe("containsValue", () => {
    it("matches a number only as a whole token", () => {
        expect(containsValue("سفارش ۲۹۵۶ ثبت شد", 2956)).toBe(true);
        expect(containsValue("سفارش 29561 ثبت شد", 2956)).toBe(false);
        expect(containsValue("مبلغ 2956.5", 2956)).toBe(false);
    });

    it("matches names across Arabic and Persian spellings", () => {
        expect(containsValue("مشتری نرگس رضايي است", "نرگس رضایی")).toBe(true);
        expect(containsValue("کیف لپ‌تاپ آریا", "كيف لپ‌تاپ آريا")).toBe(true);
    });

    it("never matches an empty needle", () => {
        expect(containsValue("anything", "")).toBe(false);
    });
});

describe("amountsIn / containsMoney", () => {
    it("applies Persian and English scale words", () => {
        expect(amountsIn("۴۵٫۹ میلیون ریال و ۲ میلیارد و 3 هزار")).toEqual([45_900_000, 2_000_000_000, 3_000]);
        expect(amountsIn("1.5 million")).toEqual([1_500_000]);
    });

    it.each([
        ["۴۵٬۹۰۰٬۰۰۰ ریال", true],
        ["۴٬۵۹۰٬۰۰۰ تومان", true],
        ["۴٫۵۹ میلیون تومان", true],
        ["۴۶ میلیون ریال", true],
        ["۵۰ میلیون ریال", false],
        ["۴۵۹ تومان", false],
    ])("%s states 45,900,000 rial: %s", (text, pass) => {
        expect(containsMoney(text, 45_900_000)).toBe(pass);
    });

    it("uses the tolerance it is given", () => {
        expect(containsMoney("۴۶ میلیون ریال", 45_900_000, 0.001)).toBe(false);
    });
});

describe("mobilesIn", () => {
    it("finds every form of an Iranian mobile", () => {
        expect(mobilesIn("۰۹۱۲۱۲۳۴۵۶۷ و +98 935 111 2233 و 00989127778899")).toEqual(["9121234567", "9351112233", "9127778899"]);
    });

    it("ignores other numbers", () => {
        expect(mobilesIn("سفارش 2956 به مبلغ 45900000")).toEqual([]);
    });
});
