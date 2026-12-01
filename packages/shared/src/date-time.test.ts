import { describe, expect, it } from "vitest";

import {
    addDays,
    calendarForLocale,
    clampDay,
    dayPresets,
    formatDateTime,
    formatDay,
    formatTime,
    formatTimeValue,
    isDayOutOfBounds,
    isGridKey,
    isIsoDay,
    isoDayToParts,
    isoToWallTime,
    lastDayOfMonth,
    minuteSteps,
    minutesOfDay,
    monthGrid,
    monthLength,
    monthOf,
    monthTitle,
    moveFocus,
    parseTime,
    partsToIsoDay,
    shiftDayByMonths,
    shiftMonth,
    timeValueToParts,
    todayIn,
    wallTimeToIso,
    weekdayHeaders,
    windowProblem,
} from "./date-time";

describe("calendar conversion", () => {
    it.each([
        ["2026-12-01", { year: 1405, month: 9, day: 10 }],
        ["2026-03-21", { year: 1405, month: 1, day: 1 }],
        ["2026-03-20", { year: 1404, month: 12, day: 29 }],
        ["2025-03-20", { year: 1403, month: 12, day: 30 }],
    ])("%s is Jalali %o and back", (ymd, parts) => {
        expect(isoDayToParts(ymd, "jalali")).toEqual(parts);
        expect(partsToIsoDay(parts, "jalali")).toBe(ymd);
    });

    it("rejects days that do not exist", () => {
        expect(isIsoDay("2026-02-30")).toBe(false);
        expect(isIsoDay("2026-2-3")).toBe(false);
        expect(isIsoDay("2028-02-29")).toBe(true);
        expect(isoDayToParts("2026-13-01", "jalali")).toBeNull();
        expect(partsToIsoDay({ year: 1404, month: 12, day: 30 }, "jalali")).toBeNull();
        expect(partsToIsoDay({ year: 2026, month: 2, day: 29 }, "gregorian")).toBeNull();
    });

    it("knows month lengths in both calendars", () => {
        expect(monthLength({ year: 1405, month: 1 }, "jalali")).toBe(31);
        expect(monthLength({ year: 1405, month: 7 }, "jalali")).toBe(30);
        expect(monthLength({ year: 1403, month: 12 }, "jalali")).toBe(30);
        expect(monthLength({ year: 1404, month: 12 }, "jalali")).toBe(29);
        expect(monthLength({ year: 2028, month: 2 }, "gregorian")).toBe(29);
    });

    it("shifts months across year ends both ways", () => {
        expect(shiftMonth({ year: 1405, month: 12 }, 1)).toEqual({ year: 1406, month: 1 });
        expect(shiftMonth({ year: 1405, month: 1 }, -1)).toEqual({ year: 1404, month: 12 });
        expect(shiftMonth({ year: 2026, month: 5 }, -17)).toEqual({ year: 2024, month: 12 });
    });

    it("clamps the day of month when shifting a day by months", () => {
        expect(shiftDayByMonths("2026-01-31", 1, "gregorian")).toBe("2026-02-28");
        /** 31 Shahrivar 1405 → Mehr has 30 days. */
        const lastOfShahrivar = partsToIsoDay({ year: 1405, month: 6, day: 31 }, "jalali")!;
        expect(isoDayToParts(shiftDayByMonths(lastOfShahrivar, 1, "jalali"), "jalali")).toEqual({
            year: 1405,
            month: 7,
            day: 30,
        });
    });

    it("picks the calendar from the locale", () => {
        expect(calendarForLocale("fa")).toBe("jalali");
        expect(calendarForLocale("en")).toBe("gregorian");
    });
});

describe("monthGrid", () => {
    it("starts Jalali months on Saturday", () => {
        /** 1 Azar 1405 = 2026-11-22, a Sunday → one Saturday blank. */
        const grid = monthGrid({ year: 1405, month: 9 }, "jalali");
        expect(grid[0]![0]).toBeNull();
        expect(grid[0]![1]).toEqual({ ymd: "2026-11-22", day: 1 });
        expect(grid.flat().filter((c) => c !== null)).toHaveLength(30);
        expect(grid.every((row) => row.length === 7)).toBe(true);
    });

    it("starts Gregorian months on Sunday", () => {
        /** 2026-11-01 is a Sunday → no leading blank. */
        const grid = monthGrid({ year: 2026, month: 11 }, "gregorian");
        expect(grid[0]![0]).toEqual({ ymd: "2026-11-01", day: 1 });
        expect(
            grid
                .at(-1)!
                .filter((c) => c !== null)
                .at(-1),
        ).toEqual({ ymd: "2026-11-30", day: 30 });
    });
});

describe("moveFocus", () => {
    const jalali = { calendar: "jalali" as const };
    it("follows reading direction for left / right", () => {
        expect(moveFocus("2026-12-01", "ArrowRight", jalali)).toBe("2026-12-02");
        expect(moveFocus("2026-12-01", "ArrowRight", { ...jalali, dir: "rtl" })).toBe("2026-11-30");
        expect(moveFocus("2026-12-01", "ArrowLeft", { ...jalali, dir: "rtl" })).toBe("2026-12-02");
        expect(moveFocus("2026-12-01", "ArrowDown", jalali)).toBe("2026-12-08");
        expect(moveFocus("2026-12-01", "ArrowUp", jalali)).toBe("2026-11-24");
    });

    it("jumps to the calendar's week start and end", () => {
        /** 2026-12-01 is a Tuesday; the Jalali week is Saturday 11-28 … Friday 12-04. */
        expect(moveFocus("2026-12-01", "Home", jalali)).toBe("2026-11-28");
        expect(moveFocus("2026-12-01", "End", jalali)).toBe("2026-12-04");
        expect(moveFocus("2026-12-01", "Home", { calendar: "gregorian" })).toBe("2026-11-29");
    });

    it("pages by month, by year with shift, and stays in bounds", () => {
        expect(isoDayToParts(moveFocus("2026-12-01", "PageDown", jalali), "jalali")).toEqual({ year: 1405, month: 10, day: 10 });
        expect(isoDayToParts(moveFocus("2026-12-01", "PageUp", { ...jalali, shift: true }), "jalali")).toEqual({
            year: 1404,
            month: 9,
            day: 10,
        });
        expect(moveFocus("2026-12-01", "ArrowDown", { ...jalali, bounds: { max: "2026-12-05" } })).toBe("2026-12-05");
        expect(moveFocus("2026-12-01", "ArrowUp", { ...jalali, bounds: { min: "2026-11-30" } })).toBe("2026-11-30");
    });

    it("recognises only grid keys", () => {
        expect(isGridKey("PageUp")).toBe(true);
        expect(isGridKey("Enter")).toBe(false);
    });
});

describe("bounds", () => {
    it("treats min and max as inclusive", () => {
        expect(isDayOutOfBounds("2026-12-01", { min: "2026-12-01" })).toBe(false);
        expect(isDayOutOfBounds("2026-11-30", { min: "2026-12-01" })).toBe(true);
        expect(isDayOutOfBounds("2026-12-02", { max: "2026-12-01" })).toBe(true);
        expect(clampDay("2026-12-09", { min: null, max: "2026-12-01" })).toBe("2026-12-01");
    });
});

describe("parseTime", () => {
    it.each([
        ["14:30", "14:30"],
        ["۱۴:۳۰", "14:30"],
        ["١٤:٣٠", "14:30"],
        ["14.30", "14:30"],
        ["14٫30", "14:30"],
        ["1430", "14:30"],
        ["930", "09:30"],
        ["9", "09:00"],
        [" 7:05 ", "07:05"],
        ["00:00", "00:00"],
        ["23:59", "23:59"],
    ])("reads %j as %s", (input, out) => {
        const parts = parseTime(input);
        expect(parts).not.toBeNull();
        expect(formatTimeValue(parts!)).toBe(out);
    });

    it.each(["", "24:00", "25:00", "12:60", "12:5", "2pm", "12:30:00", "abc", "12345"])("refuses %j", (input) => {
        expect(parseTime(input)).toBeNull();
    });

    it("accepts 24:00 only when end of day is allowed", () => {
        expect(parseTime("24:00", { allowEndOfDay: true })).toEqual({ hour: 24, minute: 0 });
        expect(parseTime("24:30", { allowEndOfDay: true })).toBeNull();
        expect(minutesOfDay("24:00")).toBe(1440);
        expect(minutesOfDay("01:15")).toBe(75);
    });

    it("reads only canonical stored values", () => {
        expect(timeValueToParts("09:05")).toEqual({ hour: 9, minute: 5 });
        expect(timeValueToParts("9:05")).toBeNull();
        expect(timeValueToParts(null)).toBeNull();
    });

    it("offers minute steps from :00", () => {
        expect(minuteSteps(15)).toEqual([0, 15, 30, 45]);
        expect(minuteSteps(5)).toHaveLength(12);
        expect(minuteSteps(0)).toHaveLength(60);
    });
});

describe("shop zone wall time", () => {
    it("stores 14:30 in Tehran as 11:00Z and reads it back as 14:30", () => {
        const iso = wallTimeToIso({ ymd: "2026-12-01", time: "14:30" }, "Asia/Tehran");
        expect(iso).toBe("2026-12-01T11:00:00.000Z");
        expect(isoToWallTime(iso, "Asia/Tehran")).toEqual({ ymd: "2026-12-01", time: "14:30" });
    });

    it("crosses the day boundary in the zone, not in UTC", () => {
        expect(wallTimeToIso({ ymd: "2026-12-01", time: "02:00" }, "Asia/Tehran")).toBe("2026-11-30T22:30:00.000Z");
        expect(isoToWallTime("2026-11-30T22:30:00Z", "Asia/Tehran")).toEqual({ ymd: "2026-12-01", time: "02:00" });
    });

    it("honours DST in zones that have it", () => {
        expect(wallTimeToIso({ ymd: "2026-07-01", time: "09:00" }, "Europe/Berlin")).toBe("2026-07-01T07:00:00.000Z");
        expect(wallTimeToIso({ ymd: "2026-01-01", time: "09:00" }, "Europe/Berlin")).toBe("2026-01-01T08:00:00.000Z");
    });

    it("rejects malformed input", () => {
        expect(wallTimeToIso({ ymd: "2026-02-30", time: "10:00" })).toBeNull();
        expect(wallTimeToIso({ ymd: "2026-02-01", time: "1000" })).toBeNull();
        expect(isoToWallTime("nope")).toBeNull();
        expect(isoToWallTime(null)).toBeNull();
    });

    it("knows today in the zone", () => {
        expect(todayIn("Asia/Tehran", Date.parse("2026-11-30T21:00:00Z"))).toBe("2026-12-01");
        expect(todayIn("UTC", Date.parse("2026-11-30T21:00:00Z"))).toBe("2026-11-30");
    });
});

describe("display", () => {
    it("formats days in the locale's calendar with its digits", () => {
        expect(formatDay("2026-12-01", "fa")).toBe("۱۰ آذر ۱۴۰۵");
        expect(formatDay("2026-12-01", "en")).toBe("1 December 2026");
        expect(formatDay("2026-12-01", "fa", { weekday: true })).toBe("سه‌شنبه ۱۰ آذر ۱۴۰۵");
        expect(formatDay("2026-12-01", "en", { weekday: true })).toBe("Tuesday, 1 December 2026");
        expect(formatDay("bad", "fa")).toBe("");
    });

    it("formats an instant as shop wall time", () => {
        expect(formatDateTime("2026-12-01T11:00:00Z", "fa")).toBe("۱۰ آذر ۱۴۰۵، ۱۴:۳۰");
        expect(formatDateTime("2026-12-01T11:00:00Z", "en")).toBe("1 December 2026, 14:30");
        expect(formatDateTime(null, "en")).toBe("");
        expect(formatTime("09:05", "fa")).toBe("۰۹:۰۵");
    });

    it("titles months and orders weekday headers from the week start", () => {
        expect(monthTitle({ year: 1405, month: 9 }, "jalali", "fa")).toBe("آذر ۱۴۰۵");
        expect(monthTitle({ year: 2026, month: 12 }, "gregorian", "en")).toBe("December 2026");
        expect(weekdayHeaders("jalali", "fa").map((h) => h.short)).toEqual(["ش", "ی", "د", "س", "چ", "پ", "ج"]);
        expect(weekdayHeaders("gregorian", "en")[0]).toEqual({ short: "Su", long: "Sunday" });
    });
});

describe("presets and rules", () => {
    it("offers today, tomorrow, next week and the end of the shown calendar's month", () => {
        expect(dayPresets("2026-12-01", "jalali")).toEqual([
            { key: "today", ymd: "2026-12-01" },
            { key: "tomorrow", ymd: "2026-12-02" },
            { key: "next_week", ymd: "2026-12-08" },
            /** 30 Azar 1405. */
            { key: "end_of_month", ymd: "2026-12-21" },
        ]);
        expect(dayPresets("2026-12-01", "gregorian").at(-1)).toEqual({ key: "end_of_month", ymd: "2026-12-31" });
        expect(lastDayOfMonth(monthOf("2026-12-01", "jalali"), "jalali")).toBe("2026-12-21");
        expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    });

    it("requires the end of a window to be after its start", () => {
        expect(windowProblem("2026-12-02T00:00:00Z", "2026-12-01T00:00:00Z")).toBe("order");
        expect(windowProblem("2026-12-01T00:00:00Z", "2026-12-01T00:00:00Z")).toBe("order");
        expect(windowProblem("2026-12-01T00:00:00Z", "2026-12-01T00:01:00Z")).toBeNull();
        expect(windowProblem("2026-12-01T00:00:00Z", null)).toBeNull();
    });
});
