import { describe, expect, it } from "vitest";

import { formatToman } from "./format";

const NBSP = " ";

describe("formatToman", () => {
    it("renders the hero order #۱۰۴۸ total in Toman with Persian digits and grouping", () => {
        expect(formatToman(18_400_000)).toBe(`۱٬۸۴۰٬۰۰۰${NBSP}تومان`);
    });

    it("drops the unit on request", () => {
        expect(formatToman(18_400_000, { withSymbol: false })).toBe("۱٬۸۴۰٬۰۰۰");
    });

    it("rounds Rial to whole Toman", () => {
        expect(formatToman(5_605)).toBe(`۵۶۱${NBSP}تومان`);
    });

    it("signs a negative amount with RLM + U+2212, glued to the digits", () => {
        expect(formatToman(-11_870)).toBe(`‏−۱٬۱۸۷${NBSP}تومان`);
    });

    it("never signs zero, even a rounded-away negative", () => {
        expect(formatToman(0)).toBe(`۰${NBSP}تومان`);
        expect(formatToman(-4)).toBe(`۰${NBSP}تومان`);
    });
});
