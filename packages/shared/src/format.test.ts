import { afterEach, describe, expect, it, vi } from "vitest";

import { formatNumber, formatOrderNumber, formatPercent } from "./format";

afterEach(() => {
    vi.restoreAllMocks();
});

describe("formatNumber", () => {
    it.each([
        [1234567, "fa", "۱٬۲۳۴٬۵۶۷"],
        [1234567, "en", "1,234,567"],
        [45.8, "fa", "۴۵٫۸"],
        [0, "fa", "۰"],
        [-3, "en", "-3"],
    ] as const)("formats %d in %s as %s", (value, locale, expected) => {
        expect(formatNumber(value, locale)).toBe(expected);
    });

    it("never mixes Persian digits with Latin separators", () => {
        expect(formatNumber(1840000.5, "fa")).not.toMatch(/[,.0-9]/);
    });

    it("builds each Intl formatter once", () => {
        formatNumber(1, "fa");
        const spy = vi.spyOn(Intl, "NumberFormat");
        formatNumber(2, "fa");
        formatNumber(3, "fa");
        expect(spy).not.toHaveBeenCalled();
    });
});

describe("formatOrderNumber", () => {
    it.each([
        [1048, "fa", "۱۰۴۸"],
        [1048, "en", "1048"],
        [123456, "fa", "۱۲۳۴۵۶"],
        [1048.9, "fa", "۱۰۴۸"],
    ] as const)("formats order %d in %s as %s, never grouped", (value, locale, expected) => {
        expect(formatOrderNumber(value, locale)).toBe(expected);
    });
});

describe("formatPercent", () => {
    it.each([
        [9, "en", 1, "9%"],
        [9.25, "en", 2, "9.25%"],
        [12.5, "fa", 1, "۱۲٫۵٪"],
        [12.54, "fa", 1, "۱۲٫۵٪"],
        [100, "fa", 0, "۱۰۰٪"],
    ] as const)("formats %d in %s (%d digits) as %s", (value, locale, digits, expected) => {
        expect(formatPercent(value, locale, digits)).toBe(expected);
    });
});
