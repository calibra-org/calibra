import { describe, expect, it } from "vitest";

import { code128Bars, code128Pattern, code128Values } from "./barcode";

describe("Code 128 B", () => {
    it("every symbol is 11 modules wide and the stop 13", () => {
        for (let value = 0; value <= 105; value += 1) {
            const sum = [...code128Pattern(value)].reduce((total, width) => total + Number(width), 0);
            expect(sum, String(value)).toBe(11);
        }
        expect([...code128Pattern(106)].reduce((total, width) => total + Number(width), 0)).toBe(13);
    });

    it("adds start B, the weighted mod-103 checksum and the stop", () => {
        expect(code128Values("PJJ123C")).toEqual([104, 48, 42, 42, 17, 18, 19, 35, 55, 106]);
    });

    it("lays the bars out left to right; a 4-digit order is 2 + 4 + 1 symbols of 11 and a stop", () => {
        const { bars, modules } = code128Bars("1240");
        expect(modules).toBe(11 * 6 + 13);
        expect(bars[0]).toEqual([0, 2]);
    });

    it("refuses characters outside set B", () => {
        expect(() => code128Values("۱۲۴۰")).toThrow(RangeError);
    });
});
