import { describe, expect, it } from "vitest";

import { formatQuantity, parseQuantity } from "./quantity";
import { numberToPersianWords } from "./words";

describe("numberToPersianWords", () => {
    it.each([
        [0, "صفر"],
        [1, "یک"],
        [10, "ده"],
        [11, "یازده"],
        [19, "نوزده"],
        [20, "بیست"],
        [21, "بیست و یک"],
        [100, "یکصد"],
        [101, "یکصد و یک"],
        [110, "یکصد و ده"],
        [215, "دویست و پانزده"],
        [999, "نهصد و نود و نه"],
        [1000, "یک هزار"],
        [1001, "یک هزار و یک"],
        [12_000, "دوازده هزار"],
        [100_000, "یکصد هزار"],
        [549_167, "پانصد و چهل و نه هزار و یکصد و شصت و هفت"],
        [1_000_000, "یک میلیون"],
        [2_000_500, "دو میلیون و پانصد"],
        [1_000_000_000, "یک میلیارد"],
        [3_040_000_017, "سه میلیارد و چهل میلیون و هفده"],
        [10_000_000_000_000, "ده تریلیون"],
        [-25, "منفی بیست و پنج"],
    ])("%s → %s", (value, words) => {
        expect(numberToPersianWords(value)).toBe(words);
    });

    it("spells the design's worked-example total in Toman", () => {
        expect(numberToPersianWords(5_491_670 / 10)).toBe("پانصد و چهل و نه هزار و یکصد و شصت و هفت");
    });

    it("takes bigint up to just under 10¹⁵ and refuses beyond", () => {
        expect(numberToPersianWords(999_999_999_999_999n)).toBe(
            "نهصد و نود و نه تریلیون و نهصد و نود و نه میلیارد و نهصد و نود و نه میلیون و نهصد و نود و نه هزار و نهصد و نود و نه",
        );
        expect(() => numberToPersianWords(1_000_000_000_000_000n)).toThrow(RangeError);
    });

    it("refuses fractions and unsafe numbers", () => {
        expect(() => numberToPersianWords(1.5)).toThrow(RangeError);
        expect(() => numberToPersianWords(Number.MAX_SAFE_INTEGER + 2)).toThrow(RangeError);
    });
});

describe("formatQuantity", () => {
    it.each([
        [1000, "fa", "۱"],
        [2500, "fa", "۲٫۵"],
        [2050, "fa", "۲٫۰۵"],
        [1, "fa", "۰٫۰۰۱"],
        [1_250_000, "fa", "۱٬۲۵۰"],
        [1_000_000_000, "fa", "۱٬۰۰۰٬۰۰۰"],
        [2500, "en", "2.5"],
        [1_234_567, "en", "1,234.567"],
    ])("%s milli in %s → %s", (milli, locale, text) => {
        expect(formatQuantity(milli, locale)).toBe(text);
    });

    it("refuses negative and fractional milli values", () => {
        expect(() => formatQuantity(-1000, "fa")).toThrow(RangeError);
        expect(() => formatQuantity(1.5, "fa")).toThrow(RangeError);
    });
});

describe("parseQuantity", () => {
    it.each([
        ["2", 2000],
        ["۲٫۵", 2500],
        ["۲/۵", 2500],
        ["2.5", 2500],
        ["٢٫٥", 2500],
        ["0.001", 1],
        ["۱٬۲۵۰", 1_250_000],
        [" 3 ", 3000],
        ["5.", 5000],
    ])("%s → %s", (text, milli) => {
        expect(parseQuantity(text)).toBe(milli);
    });

    it.each(["", "abc", "-1", "1.2345", "1.2.3", ".5", "1e3", "1234567890123"])("refuses %j", (text) => {
        expect(parseQuantity(text)).toBeNull();
    });

    it("round-trips with formatQuantity", () => {
        for (const milli of [1, 999, 1000, 2500, 123_456, 1_000_000_000]) {
            expect(parseQuantity(formatQuantity(milli, "fa"))).toBe(milli);
            expect(parseQuantity(formatQuantity(milli, "en"))).toBe(milli);
        }
    });
});
