import { describe, expect, it } from "vitest";

import { formatPercent, formatSignedDelta, roundDelta } from "./format";

const LRM = "\u200e";

describe("formatSignedDelta", () => {
    it.each([
        [12.5, "en", "+12.5%"],
        [-3.4, "en", "-3.4%"],
        [0, "en", "0.0%"],
        [12.5, "fa", `${LRM}+۱۲٫۵٪`],
        [-3.4, "fa", `${LRM}−۳٫۴٪`],
        [0, "fa", "۰٫۰٪"],
    ] as const)("formats %d%% under %s as %s", (value, locale, expected) => {
        expect(formatSignedDelta(value, locale)).toBe(expected);
    });

    it("renders absolute deltas as signed whole numbers with locale digits", () => {
        expect(formatSignedDelta(1200, "en", "absolute")).toBe("+1,200");
        expect(formatSignedDelta(-7, "fa", "absolute")).toBe(`${LRM}−۷`);
        expect(formatSignedDelta(0, "fa", "absolute")).toBe("۰");
    });

    it("never leaves a Latin digit in Persian output", () => {
        expect(formatSignedDelta(98.76, "fa")).not.toMatch(/[0-9]/);
    });
});

describe("formatPercent", () => {
    it.each([
        [9, "en", 2, "9%"],
        [9.25, "en", 2, "9.25%"],
        [9, "fa", 2, "۹٪"],
        [9.25, "fa", 2, "۹٫۲۵٪"],
        [12.345, "en", 1, "12.3%"],
    ] as const)("formats %d under %s (max %d digits) as %s", (value, locale, digits, expected) => {
        expect(formatPercent(value, locale, digits)).toBe(expected);
    });
});

describe("roundDelta", () => {
    it("rounds percent to one decimal and counts to whole numbers", () => {
        expect(roundDelta(12.345, "percent")).toBe(12.3);
        expect(roundDelta(4.6, "absolute")).toBe(5);
    });

    it("collapses tiny negatives to an unsigned zero so the chip reads flat", () => {
        expect(Object.is(roundDelta(-0.04, "percent"), 0)).toBe(true);
        expect(Object.is(roundDelta(-0.4, "absolute"), 0)).toBe(true);
    });
});
