import { describe, expect, it } from "vitest";

import {
    allowedIntervals,
    comparisonRange,
    effectiveInterval,
    formatBucketLabel,
    formatBucketTick,
    formatRangeLabel,
    parseDay,
    rangeDays,
    rangeToInstants,
    resolvePreset,
    shopDayStart,
} from "./report-range";

/** 12 Azar 1405, mid-afternoon in Tehran. */
const NOW = new Date("2026-12-03T12:00:00Z");

describe("resolvePreset", () => {
    it.each([
        ["today", "2026-12-03", "2026-12-03"],
        ["yesterday", "2026-12-02", "2026-12-02"],
        ["last7", "2026-11-27", "2026-12-03"],
        ["last30", "2026-11-04", "2026-12-03"],
        /** 1 Azar 1405 = 2026-11-22; Aban 1405 = 2026-10-23 … 2026-11-21. */
        ["thisMonth", "2026-11-22", "2026-12-03"],
        ["lastMonth", "2026-10-23", "2026-11-21"],
        /** Autumn (Mehr–Azar) starts 1 Mehr = 2026-09-23; 1 Farvardin 1405 = 2026-03-21. */
        ["thisQuarter", "2026-09-23", "2026-12-03"],
        ["thisYear", "2026-03-21", "2026-12-03"],
    ] as const)("%s resolves to Jalali shop days", (preset, from, to) => {
        expect(resolvePreset(preset, "jalali", NOW)).toEqual({ from, to });
    });

    it("uses Gregorian months under the Gregorian calendar", () => {
        expect(resolvePreset("thisMonth", "gregorian", NOW)).toEqual({ from: "2026-12-01", to: "2026-12-03" });
        expect(resolvePreset("lastMonth", "gregorian", NOW)).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    });

    it("reads today in Tehran: 01:00 Tehran on 1 Azar is already the new month", () => {
        /** 2026-11-21T21:30Z is 01:00 on 2026-11-22 (1 Azar) in Tehran, while UTC still says 21 Nov (30 Aban). */
        expect(resolvePreset("thisMonth", "jalali", new Date("2026-11-21T21:30:00Z"))).toEqual({
            from: "2026-11-22",
            to: "2026-11-22",
        });
    });
});

describe("comparisonRange", () => {
    const range = { from: "2026-11-22", to: "2026-11-30" };

    it("previous period is the same number of days right before", () => {
        expect(comparisonRange(range, "previous_period", "jalali")).toEqual({ from: "2026-11-13", to: "2026-11-21" });
        expect(comparisonRange({ from: "2026-12-03", to: "2026-12-03" }, "previous_period", "jalali")).toEqual({
            from: "2026-12-02",
            to: "2026-12-02",
        });
    });

    it("previous year is the same Jalali days a year earlier", () => {
        /** 1–9 Azar 1404 = 2025-11-22 … 2025-11-30. */
        expect(comparisonRange(range, "previous_year", "jalali")).toEqual({ from: "2025-11-22", to: "2025-11-30" });
    });

    it("none is no comparison", () => {
        expect(comparisonRange(range, "none", "jalali")).toBeNull();
    });
});

describe("intervals", () => {
    it("counts days with both ends", () => {
        expect(rangeDays({ from: "2026-11-22", to: "2026-11-22" })).toBe(1);
        expect(rangeDays({ from: "2026-11-04", to: "2026-12-03" })).toBe(30);
    });

    it("offers only the units that read sensibly for the window", () => {
        expect(allowedIntervals(1)).toEqual([]);
        expect(allowedIntervals(7)).toEqual(["day"]);
        expect(allowedIntervals(30)).toEqual(["day", "week"]);
        expect(allowedIntervals(90)).toEqual(["day", "week", "month"]);
        expect(allowedIntervals(700)).toEqual(["week", "month"]);
    });

    it("falls back to the automatic unit when a forced one does not suit the window", () => {
        expect(effectiveInterval("month", 7)).toBe("day");
        expect(effectiveInterval("week", 30)).toBe("week");
        expect(effectiveInterval("auto", 90)).toBe("week");
        expect(effectiveInterval("auto", 300)).toBe("month");
    });
});

describe("labels", () => {
    it("names the window in Persian", () => {
        expect(formatRangeLabel({ from: "2026-10-23", to: "2026-11-21" }, "fa")).toBe("۱ آبان – ۳۰ آبان ۱۴۰۵");
        expect(formatRangeLabel({ from: "2026-11-22", to: "2026-11-30" }, "fa")).toBe("۱ آذر – ۹ آذر ۱۴۰۵");
        expect(formatRangeLabel({ from: "2026-12-03", to: "2026-12-03" }, "fa")).toBe("۱۲ آذر ۱۴۰۵");
        expect(formatRangeLabel({ from: "2026-03-10", to: "2026-03-25" }, "fa")).toBe("۱۹ اسفند ۱۴۰۴ – ۵ فروردین ۱۴۰۵");
    });

    it("names buckets: days for weeks, the month for a whole month", () => {
        expect(formatBucketLabel("2026-11-22", "2026-12-21", "month", "fa")).toBe("آذر ۱۴۰۵");
        expect(formatBucketLabel("2026-11-28", "2026-12-04", "week", "fa")).toBe("۷ آذر – ۱۳ آذر ۱۴۰۵");
        expect(formatBucketTick("2026-11-22", "month", "fa")).toBe("آذر");
        expect(formatBucketTick("2026-11-22", "day", "fa")).toBe("۱ آذر");
    });
});

describe("Tehran day instants", () => {
    it("starts a shop day at Tehran midnight", () => {
        expect(shopDayStart("2026-11-22").toISOString()).toBe("2026-11-21T20:30:00.000Z");
        /** Before 2022 Iran kept DST: 1 Tir 1400 (2021-06-22) started at 00:00 +04:30. */
        expect(shopDayStart("2021-06-22").toISOString()).toBe("2021-06-21T19:30:00.000Z");
    });

    it("sends the map a half-open window that holds the whole last day", () => {
        expect(rangeToInstants({ from: "2026-11-22", to: "2026-11-22" })).toEqual({
            from: "2026-11-21T20:30:00.000Z",
            to: "2026-11-22T20:30:00.000Z",
        });
    });

    it("rejects malformed days", () => {
        expect(parseDay("2026-02-30")).toBeNull();
        expect(parseDay("1405-09-01x")).toBeNull();
    });
});
