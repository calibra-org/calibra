import { describe, expect, it } from "vitest";

import { ToolError } from "../api/errors";

import {
    addDays,
    dateOut,
    dayOut,
    jalaliOf,
    parseDateInput,
    parseDayInput,
    previousPeriod,
    previousYear,
    rangeDays,
    rangeLabel,
    resolvePreset,
    shopDay,
} from "./dates";

/** 2026-12-07 10:00 Tehran: Monday, Jalali 1405-09-16. */
const NOW = new Date("2026-12-07T06:30:00.000Z");

function codeOf(run: () => unknown): string | null {
    try {
        run();
    } catch (error) {
        return error instanceof ToolError ? error.payload.code : "other";
    }
    return null;
}

describe("shop days", () => {
    it("reads the shop day in the shop zone, not UTC", () => {
        expect(shopDay(new Date("2026-12-06T21:00:00.000Z"))).toBe("2026-12-07");
        expect(shopDay(new Date("2026-12-06T20:00:00.000Z"))).toBe("2026-12-06");
    });

    it("converts Gregorian days to Jalali", () => {
        expect(jalaliOf("2026-12-07")).toBe("1405-09-16");
        expect(jalaliOf("2026-03-21")).toBe("1405-01-01");
    });

    it("adds days across month and year ends", () => {
        expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
        expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    });
});

describe("date input", () => {
    it("reads a Jalali date as the start of that shop day", () => {
        expect(parseDateInput("1405-09-16", "from").toISOString()).toBe("2026-12-06T20:30:00.000Z");
    });

    it("reads a bare date as the end of the shop day for an upper bound", () => {
        expect(parseDateInput("2026-12-07", "to").toISOString()).toBe("2026-12-07T20:29:59.999Z");
    });

    it("accepts Persian digits", () => {
        expect(parseDayInput("۱۴۰۵-۰۹-۱۶")).toBe("2026-12-07");
    });

    it("honours an explicit offset and reads a zoneless datetime in the shop zone", () => {
        expect(parseDateInput("2026-12-07T10:00:00Z", "from").toISOString()).toBe("2026-12-07T10:00:00.000Z");
        expect(parseDateInput("2026-12-07T10:00:00+03:30", "from").toISOString()).toBe("2026-12-07T06:30:00.000Z");
        expect(parseDateInput("2026-12-07 10:00", "from").toISOString()).toBe("2026-12-07T06:30:00.000Z");
    });

    it.each(["1405-13-01", "2026-02-30", "yesterday", "2026-12-07T25:00"])("refuses %s with INVALID_INPUT", (raw) => {
        expect(codeOf(() => parseDateInput(raw, "from"))).toBe("INVALID_INPUT");
    });
});

describe("date output", () => {
    it("carries ISO (second precision), Jalali and a Persian display", () => {
        const out = dateOut("2026-12-07T06:30:00.123Z");
        expect(out.iso).toBe("2026-12-07T06:30:00Z");
        expect(out.jalali).toBe("1405-09-16");
        expect(out.display).toMatch(/[۰-۹]/);
    });

    it("keeps a shop day as a day", () => {
        expect(dayOut("2026-12-07")).toMatchObject({ iso: "2026-12-07", jalali: "1405-09-16" });
    });
});

describe("presets", () => {
    it.each([
        ["today", "2026-12-07", "2026-12-07"],
        ["yesterday", "2026-12-06", "2026-12-06"],
        ["this_week", "2026-12-05", "2026-12-07"],
        ["last_7_days", "2026-12-01", "2026-12-07"],
        ["last_30_days", "2026-11-08", "2026-12-07"],
        ["this_month", "2026-11-22", "2026-12-07"],
        ["last_month", "2026-10-23", "2026-11-21"],
        ["this_year", "2026-03-21", "2026-12-07"],
        ["last_year", "2025-03-21", "2026-03-20"],
    ] as const)("%s spans %s to %s (Jalali months, week from Saturday)", (preset, from, to) => {
        expect(resolvePreset(preset, NOW)).toEqual({ from, to });
    });

    it("compares with the previous period of equal length", () => {
        const range = { from: "2026-12-01", to: "2026-12-07" };
        expect(rangeDays(range)).toBe(7);
        expect(previousPeriod(range)).toEqual({ from: "2026-11-24", to: "2026-11-30" });
    });

    it("compares with the previous Jalali or Gregorian year", () => {
        const range = { from: "2026-11-22", to: "2026-12-07" };
        expect(jalaliOf(previousYear(range, "jalali").from)).toBe("1404-09-01");
        expect(previousYear({ from: "2028-02-29", to: "2028-02-29" }, "gregorian")).toEqual({
            from: "2027-02-28",
            to: "2027-02-28",
        });
    });

    it("labels a range in Jalali", () => {
        expect(rangeLabel({ from: "2026-11-22", to: "2026-12-07" })).toBe("1405-09-01 – 1405-09-16");
        expect(rangeLabel({ from: "2026-12-07", to: "2026-12-07" })).toBe("1405-09-16");
    });
});
