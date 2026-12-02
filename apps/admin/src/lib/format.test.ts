import { describe, expect, it, vi } from "vitest";

import {
    calendarDayDiff,
    formatDate,
    formatNumber,
    formatPercent,
    formatRelativeDay,
    formatRelativeTime,
    formatSignedDelta,
    moneyUnit,
    roundDelta,
} from "./format";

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

describe("Intl formatter caching", () => {
    it("reuses one Intl.DateTimeFormat per locale + options across calls", () => {
        const options = { month: "short", day: "numeric" } as const;
        formatDate("2026-03-04T12:00:00Z", "en", options);
        const spy = vi.spyOn(Intl, "DateTimeFormat");
        expect(formatDate("2026-03-05T12:00:00Z", "en", options)).toBe("Mar 5");
        expect(formatDate("2026-03-06T12:00:00Z", "en", { ...options })).toBe("Mar 6");
        expect(spy).not.toHaveBeenCalled();
        spy.mockRestore();
    });

    it("keeps formatters for different options and locales apart", () => {
        expect(formatDate("2026-03-05T12:00:00Z", "en", { month: "long" })).toBe("March");
        expect(formatDate("2026-03-05T12:00:00Z", "en", { month: "short" })).toBe("Mar");
        expect(formatDate("2026-03-05T12:00:00Z", "en", { year: "numeric" })).toBe("2026");
        expect(formatDate("2026-03-05T12:00:00Z", "fa", { year: "numeric" })).not.toBe("2026");
    });

    it("never constructs an Intl.NumberFormat per formatNumber / formatSignedDelta call", () => {
        formatSignedDelta(1, "fa");
        formatSignedDelta(1, "fa", "absolute");
        formatSignedDelta(1, "en");
        formatNumber(1, "en");
        formatNumber(1, "fa");
        const spy = vi.spyOn(Intl, "NumberFormat");
        expect(formatNumber(1234567, "en")).toBe("1,234,567");
        expect(formatNumber(1234, "fa")).toBe("۱٬۲۳۴");
        expect(formatSignedDelta(12.5, "en")).toBe("+12.5%");
        formatSignedDelta(-3, "fa");
        formatSignedDelta(4, "fa", "absolute");
        expect(spy).not.toHaveBeenCalled();
        spy.mockRestore();
    });

    it("reuses the relative-time formatter per locale", () => {
        const reference = new Date("2026-03-05T12:00:00Z");
        formatRelativeTime("2026-03-05T11:58:00Z", "en", reference);
        const spy = vi.spyOn(Intl, "RelativeTimeFormat");
        expect(formatRelativeTime("2026-03-05T11:58:00Z", "en", reference)).toBe("2 minutes ago");
        expect(formatRelativeTime("2026-03-05T11:59:30Z", "en", reference)).toBe("30 seconds ago");
        expect(spy).not.toHaveBeenCalled();
        spy.mockRestore();
    });
});

describe("calendarDayDiff / formatRelativeDay", () => {
    const reference = new Date(2026, 11, 2, 23, 50);

    it("counts midnights crossed, not 24-hour spans", () => {
        expect(calendarDayDiff(new Date(2026, 11, 3, 0, 10).toISOString(), reference)).toBe(1);
        expect(calendarDayDiff(new Date(2026, 11, 2, 0, 5).toISOString(), reference)).toBe(0);
        expect(calendarDayDiff(new Date(2026, 10, 29, 12, 0).toISOString(), reference)).toBe(-3);
    });

    it.each([
        [0, "امروز"],
        [-1, "دیروز"],
        [-3, "۳ روز پیش"],
        [5, "۵ روز دیگر"],
    ])("%d days → %s", (days, expected) => {
        expect(formatRelativeDay(new Date(2026, 11, 2 + days, 9, 0).toISOString(), "fa", reference)).toBe(expected);
    });

    it("returns null beyond the window so the caller shows the absolute date", () => {
        expect(formatRelativeDay(new Date(2026, 11, 10, 9, 0).toISOString(), "fa", reference)).toBeNull();
        expect(formatRelativeDay(new Date(2026, 11, 9, 9, 0).toISOString(), "fa", reference)).toBe("۷ روز دیگر");
    });
});

describe("moneyUnit", () => {
    it("names the display unit per locale, after the number by default", () => {
        expect(moneyUnit("fa")).toEqual({ label: "تومان", position: "end" });
        expect(moneyUnit("en")).toEqual({ label: "Toman", position: "end" });
    });
});
