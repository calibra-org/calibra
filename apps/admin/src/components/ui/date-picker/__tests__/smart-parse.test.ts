import { describe, expect, it } from "vitest";

import { describeSmartValue, formatSmartValue } from "../smart/describe";
import { canonicalize } from "../smart/normalize";
import {
    ACCEPT_ANY,
    ACCEPT_RANGE,
    ACCEPT_SINGLE,
    type DatePreference,
    parseSmartDate,
    type SmartAccept,
    type SmartDateContext,
    type SmartDateResult,
    type SmartValue,
} from "../smart/parse-smart";
import type { Calendar } from "../types";

/**
 * Thursday 3 December 2026 = پنجشنبه ۱۲ آذر ۱۴۰۵. Local-time constructor so the calendar day holds
 * in any host timezone. 1403 and 1408 are Jalali leap years (اسفند has 30 days); 1404–1407 are not.
 */
const NOW = new Date(2026, 11, 3, 12, 0, 0);

/** Compact spelling of a value so a table row fits on one line. */
function short(value: SmartValue): string {
    switch (value.kind) {
        case "day":
            return `day ${value.day}`;
        case "range":
            return `range ${value.start}..${value.end}`;
        case "from":
            return `from ${value.start}`;
        case "until":
            return `until ${value.end}`;
        case "period":
            return `${value.granularity} ${value.value}`;
    }
}

function outcome(result: SmartDateResult): string {
    return result.ok ? short(result.value) : `error ${result.error.code}`;
}

interface Options {
    calendar?: Calendar;
    locale?: "fa" | "en";
    prefer?: DatePreference;
    accept?: SmartAccept;
    min?: Date;
    max?: Date;
}

function parse(text: string, options: Options = {}): SmartDateResult {
    const ctx: SmartDateContext = {
        calendar: options.calendar ?? "jalali",
        locale: options.locale ?? (options.calendar === "gregorian" ? "en" : "fa"),
        now: NOW,
        prefer: options.prefer ?? "past",
        accept: options.accept ?? ACCEPT_ANY,
        min: options.min,
        max: options.max,
    };
    return parseSmartDate(text, ctx);
}

type Row = [input: string, expected: string];

function table(name: string, rows: Row[], options: Options = {}) {
    describe(name, () => {
        it.each(rows)("%s → %s", (input, expected) => {
            expect(outcome(parse(input, options))).toBe(expected);
        });
    });
}

table("the owner's strings", [
    ["20 بهمن", "day 1404-11-20"],
    ["۱۳ آبان – 20 بهمن", "range 1405-08-13..1405-11-20"],
    ["۱۳ آبان – ۲۰ بهمن", "range 1405-08-13..1405-11-20"],
    ["۱۰ تا ۲۰ بهمن", "range 1404-11-10..1404-11-20"],
    ["۳ روز پیش", "day 1405-09-09"],
    ["1405/11/20", "day 1405-11-20"],
]);

table("digits, spacing and letters", [
    ["۲۰ بهمن", "day 1404-11-20"],
    ["٢٠ بهمن", "day 1404-11-20"],
    ["  20   بهمن  ", "day 1404-11-20"],
    ["۲۰بهمن ۱۴۰۵", "day 1405-11-20"],
    ["٥ دي", "day 1404-10-05"],
    ["۱۴۰۵/۱۱/۲۰", "day 1405-11-20"],
    ["١٤٠٥-١١-٢٠", "day 1405-11-20"],
    ["۱۴۰۵/11/۲۰", "day 1405-11-20"],
    ["سه‌شنبه", "day 1405-09-10"],
    ["سه شنبه", "day 1405-09-10"],
    ["سهشنبه", "day 1405-09-10"],
    ["پس‌فردا", "day 1405-09-14"],
    ["پس فردا", "day 1405-09-14"],
    ["هفته‌ی آینده", "range 1405-09-14..1405-09-20"],
    ["هفتهٔ آینده", "range 1405-09-14..1405-09-20"],
    ["آبان ۱۴۰۵", "month 1405-08"],
    ["ابان ۱۴۰۵", "month 1405-08"],
]);

table("day + Persian month, with or without a year", [
    ["۲۰ بهمن ۱۴۰۵", "day 1405-11-20"],
    ["20 بهمن 1405", "day 1405-11-20"],
    ["بهمن ۲۰", "day 1404-11-20"],
    ["بهمن ۲۰ ۱۴۰۵", "day 1405-11-20"],
    ["۱۴۰۵ بهمن ۲۰", "day 1405-11-20"],
    ["۲۰ بهمن ماه ۱۴۰۵", "day 1405-11-20"],
    ["۲۰ام بهمن", "day 1404-11-20"],
    ["۲۰ ام بهمن", "day 1404-11-20"],
    ["بیستم بهمن", "day 1404-11-20"],
    ["بیست بهمن", "day 1404-11-20"],
    ["بیست و یکم اسفند", "day 1404-12-21"],
    ["سی ام شهریور", "day 1405-06-30"],
    ["سی‌ام شهریور", "day 1405-06-30"],
    ["سوم دی", "day 1404-10-03"],
    ["اول اسفند", "day 1404-12-01"],
    ["آخر بهمن", "day 1404-11-30"],
    ["آخر اسفند ۱۴۰۳", "day 1403-12-30"],
    ["آخر اسفند ۱۴۰۴", "day 1404-12-29"],
    ["شنبه ۲۰ بهمن ۱۴۰۵", "day 1405-11-20"],
    ["۱۲ آذر", "day 1405-09-12"],
    ["۱۳ آذر", "day 1404-09-13"],
    ["10 فرور", "day 1405-01-10"],
    ["۱۰ فروردین", "day 1405-01-10"],
    ["۵ اردی‌بهشت", "day 1405-02-05"],
    ["۵ اردیبهشت", "day 1405-02-05"],
    ["۵ اردبهشت", "day 1405-02-05"],
    ["۷ امرداد", "day 1405-05-07"],
    ["بهمم ۲۰", "day 1404-11-20"],
    ["۲۰ اسفن", "day 1404-12-20"],
    ["20 bahman 1405", "day 1405-11-20"],
]);

table("Gregorian month names convert to Jalali", [
    ["Feb 9", "day 1404-11-20"],
    ["feb 9 2027", "day 1405-11-20"],
    ["9 February 2027", "day 1405-11-20"],
    ["۹ فوریه", "day 1404-11-20"],
    ["۹ فوریه ۲۰۲۷", "day 1405-11-20"],
    ["May 2027", "range 1406-02-11..1406-03-10"],
    ["dec 25", "day 1404-10-04"],
]);

table("numeric dates", [
    ["1405/11/20", "day 1405-11-20"],
    ["1405-11-20", "day 1405-11-20"],
    ["1405.11.20", "day 1405-11-20"],
    ["14051120", "day 1405-11-20"],
    ["20/11/1405", "day 1405-11-20"],
    ["11/20", "day 1404-11-20"],
    ["20/11", "day 1404-11-20"],
    ["11-20", "day 1404-11-20"],
    ["2027-02-09", "day 1405-11-20"],
    ["2027/02/09", "day 1405-11-20"],
    ["20270209", "day 1405-11-20"],
    ["1405/11", "month 1405-11"],
    ["1405-08", "month 1405-08"],
]);

table("whole months and years", [
    ["بهمن", "month 1404-11"],
    ["بهمن ۱۴۰۴", "month 1404-11"],
    ["آذر", "month 1405-09"],
    ["دی", "month 1404-10"],
    ["۱۴۰۴", "year 1404"],
    ["سال ۱۴۰۴", "year 1404"],
    ["2026", "range 1404-10-11..1405-10-10"],
]);

table(
    "whole months and years in a report (ranges only)",
    [
        ["بهمن", "range 1404-11-01..1404-11-30"],
        ["بهمن ۱۴۰۴", "range 1404-11-01..1404-11-30"],
        ["۱۴۰۳", "range 1403-01-01..1403-12-30"],
        ["۱۴۰۴", "range 1404-01-01..1404-12-29"],
        ["20 بهمن", "range 1404-11-20..1404-11-20"],
        ["امروز", "range 1405-09-12..1405-09-12"],
        ["این ماه", "range 1405-09-01..1405-09-30"],
        ["از ۱۰ بهمن", "range 1404-11-10..1405-09-12"],
        ["تا آخر ماه", "range 1405-09-12..1405-09-30"],
    ],
    { accept: ACCEPT_RANGE },
);

table("relative days, weeks, months", [
    ["امروز", "day 1405-09-12"],
    ["دیروز", "day 1405-09-11"],
    ["فردا", "day 1405-09-13"],
    ["پریروز", "day 1405-09-10"],
    ["پس‌فردا", "day 1405-09-14"],
    ["۳ روز پیش", "day 1405-09-09"],
    ["۳ روز قبل", "day 1405-09-09"],
    ["سه روز پیش", "day 1405-09-09"],
    ["۲ هفته پیش", "day 1405-08-28"],
    ["دو هفته قبل", "day 1405-08-28"],
    ["یک ماه پیش", "day 1405-08-12"],
    ["۳ ماه پیش", "day 1405-06-12"],
    ["یک سال پیش", "day 1404-09-12"],
    ["۱۰ روز دیگر", "day 1405-09-22"],
    ["۱۰ روز بعد", "day 1405-09-22"],
    ["۷ روز گذشته", "range 1405-09-06..1405-09-12"],
    ["۳۰ روز اخیر", "range 1405-08-13..1405-09-12"],
    ["۲ هفته آینده", "range 1405-09-12..1405-09-25"],
    ["ماه پیش", "month 1405-08"],
    ["ماه قبل", "month 1405-08"],
    ["این ماه", "month 1405-09"],
    ["ماه بعد", "month 1405-10"],
    ["این هفته", "range 1405-09-07..1405-09-13"],
    ["هفته پیش", "range 1405-08-30..1405-09-06"],
    ["هفته آینده", "range 1405-09-14..1405-09-20"],
    ["این فصل", "quarter 1405-Q3"],
    ["فصل قبل", "quarter 1405-Q2"],
    ["امسال", "year 1405"],
    ["پارسال", "year 1404"],
    ["پیرارسال", "year 1403"],
    ["سال بعد", "year 1406"],
]);

table("start and end of a period", [
    ["اول ماه", "day 1405-09-01"],
    ["آخر ماه", "day 1405-09-30"],
    ["اول سال", "day 1405-01-01"],
    ["آخر سال", "day 1405-12-29"],
    ["اول هفته", "day 1405-09-07"],
    ["آخر هفته", "day 1405-09-13"],
    ["اول ماه بعد", "day 1405-10-01"],
    ["آخر ماه قبل", "day 1405-08-30"],
    ["ابتدای این ماه", "day 1405-09-01"],
    ["پایان فصل", "day 1405-09-30"],
]);

table("weekdays", [
    ["پنجشنبه", "day 1405-09-12"],
    ["شنبه", "day 1405-09-07"],
    ["جمعه", "day 1405-09-06"],
    ["سه‌شنبه گذشته", "day 1405-09-10"],
    ["پنجشنبه گذشته", "day 1405-09-05"],
    ["جمعهٔ آینده", "day 1405-09-13"],
    ["شنبه آینده", "day 1405-09-14"],
    ["این دوشنبه", "day 1405-09-09"],
    ["یکشنبه", "day 1405-09-08"],
]);

table("quarters, halves, seasons", [
    ["پاییز", "quarter 1405-Q3"],
    ["پاییز ۱۴۰۴", "quarter 1404-Q3"],
    ["زمستان ۱۴۰۴", "quarter 1404-Q4"],
    ["فصل ۲", "quarter 1405-Q2"],
    ["فصل دوم ۱۴۰۴", "quarter 1404-Q2"],
    ["Q4 1404", "quarter 1404-Q4"],
    ["1404-Q1", "quarter 1404-Q1"],
    ["نیمسال اول", "half_year 1405-H1"],
    ["نیم‌سال دوم ۱۴۰۴", "half_year 1404-H2"],
    ["H2", "half_year 1405-H2"],
]);

table("ranges with any connector", [
    ["۱ آبان – 20 بهمن", "range 1405-08-01..1405-11-20"],
    ["۱ آبان - ۲۰ بهمن", "range 1405-08-01..1405-11-20"],
    ["۱ آبان-۲۰ بهمن", "range 1405-08-01..1405-11-20"],
    ["۱ آبان — ۲۰ بهمن", "range 1405-08-01..1405-11-20"],
    ["۱ آبان تا ۲۰ بهمن", "range 1405-08-01..1405-11-20"],
    ["۱ آبان الی ۲۰ بهمن", "range 1405-08-01..1405-11-20"],
    ["از ۱ آبان تا ۲۰ بهمن", "range 1405-08-01..1405-11-20"],
    ["بین ۱ آبان و ۲۰ بهمن", "range 1405-08-01..1405-11-20"],
    ["1405/08/01 - 1405/11/20", "range 1405-08-01..1405-11-20"],
    ["۱۰-۲۰ بهمن", "range 1404-11-10..1404-11-20"],
    ["بهمن ۱۰ تا ۲۰", "range 1404-11-10..1404-11-20"],
    ["۱۰ تا ۲۰ بهمن ۱۴۰۵", "range 1405-11-10..1405-11-20"],
    ["بین ۱۰ و ۲۰ بهمن ۱۴۰۵", "range 1405-11-10..1405-11-20"],
    ["۲۵ بهمن تا ۵", "range 1404-11-25..1404-12-05"],
    ["۲۵ تا ۵ اسفند", "range 1404-11-25..1404-12-05"],
    ["بهمن تا اسفند", "range 1404-11-01..1404-12-29"],
    ["بهمن تا اسفند ۱۴۰۳", "range 1403-11-01..1403-12-30"],
    ["۲۰ اسفند تا ۱۰ فروردین", "range 1404-12-20..1405-01-10"],
    ["۲۰ اسفند ۱۴۰۴ تا ۱۰ فروردین", "range 1404-12-20..1405-01-10"],
    ["۲۰ اسفند تا ۱۰ فروردین ۱۴۰۵", "range 1404-12-20..1405-01-10"],
    ["۱ فروردین – ۳۰ اسفند ۱۴۰۳", "range 1403-01-01..1403-12-30"],
    ["۱۳ آبان – ۲۰ بهمن ۱۴۰۴", "range 1404-08-13..1404-11-20"],
    ["۱۳ آبان ۱۴۰۴ – ۲۰ بهمن", "range 1404-08-13..1404-11-20"],
    ["امروز تا ۲۰", "range 1405-09-12..1405-09-20"],
    ["۱۴۰۳ تا ۱۴۰۴", "range 1403-01-01..1404-12-29"],
    ["دیروز تا امروز", "range 1405-09-11..1405-09-12"],
    ["از اول ماه تا امروز", "range 1405-09-01..1405-09-12"],
    ["۱۰ بهمن تا امروز", "range 1404-11-10..1405-09-12"],
    ["از ۱۰ بهمن", "from 1404-11-10"],
    ["بعد از ۱۰ بهمن", "from 1404-11-10"],
    ["تا آخر ماه", "until 1405-09-30"],
    ["قبل از ۱۰ بهمن ۱۴۰۵", "until 1405-11-10"],
]);

table("reversed ranges are swapped", [
    ["۲۰ بهمن تا ۱۰ بهمن", "range 1404-11-10..1404-11-20"],
    ["1405/11/20 - 1405/11/10", "range 1405-11-10..1405-11-20"],
    ["۲۰ بهمن ۱۴۰۵ تا ۱۰ بهمن", "range 1405-11-10..1405-11-20"],
    ["امروز تا دیروز", "range 1405-09-11..1405-09-12"],
    ["آذر تا مهر", "range 1405-07-01..1405-09-30"],
]);

table("leap years and month lengths", [
    ["۳۰ اسفند ۱۴۰۳", "day 1403-12-30"],
    ["۳۰ اسفند ۱۴۰۸", "day 1408-12-30"],
    ["1408/12/30", "day 1408-12-30"],
    ["۳۰ اسفند ۱۴۰۴", "error dayOutOfMonth"],
    ["۳۰ اسفند ۱۴۰۷", "error dayOutOfMonth"],
    ["1404/12/30", "error dayOutOfMonth"],
    ["۳۰ اسفند", "day 1403-12-30"],
    ["۳۱ اسفند", "error dayNeverInMonth"],
    ["۳۱ مهر", "error dayNeverInMonth"],
    ["۳۱ شهریور", "day 1405-06-31"],
    ["۳۱ شهریور ۱۴۰۴", "day 1404-06-31"],
    ["۱ فروردین ۱۴۰۴", "day 1404-01-01"],
    ["۲۹ اسفند ۱۴۰۴", "day 1404-12-29"],
    ["1405/07/31", "error dayOutOfMonth"],
    ["29 feb 2028", "day 1406-12-10"],
    ["2027-02-29", "error dayOutOfMonth"],
]);

table("things that are not dates", [
    ["", "error empty"],
    ["   ", "error empty"],
    ["asdf", "error unknown"],
    ["۳۲ بهمن", "error badDay"],
    ["1405/13/01", "error badMonth"],
    ["45", "error badDay"],
    ["20 به", "error unknown"],
    ["بهمن بهمن", "error unknown"],
]);

table(
    "schedules lean forward",
    [
        ["20 بهمن", "day 1405-11-20"],
        ["بهمن", "month 1405-11"],
        ["آذر", "month 1405-09"],
        ["شنبه", "day 1405-09-14"],
        ["پنجشنبه", "day 1405-09-12"],
        ["20", "day 1405-09-20"],
        ["10", "day 1405-10-10"],
        ["۱۰ تا ۲۰ بهمن", "range 1405-11-10..1405-11-20"],
        ["اول فروردین", "day 1406-01-01"],
        ["Feb 9", "day 1405-11-20"],
        ["۳۰ اسفند", "day 1408-12-30"],
    ],
    { prefer: "future" },
);

table(
    "single-day fields",
    [
        ["20 بهمن", "day 1404-11-20"],
        ["بهمن", "error needSingle"],
        ["۱۰ تا ۲۰ بهمن", "error needSingle"],
        ["از ۱۰ بهمن", "day 1404-11-10"],
        ["هفته پیش", "error needSingle"],
    ],
    { accept: ACCEPT_SINGLE },
);

table(
    "English, Gregorian",
    [
        ["today", "day 2026-12-03"],
        ["Today", "day 2026-12-03"],
        ["yesterday", "day 2026-12-02"],
        ["tomorrow", "day 2026-12-04"],
        ["day before yesterday", "day 2026-12-01"],
        ["last 7 days", "range 2026-11-27..2026-12-03"],
        ["past 30 days", "range 2026-11-04..2026-12-03"],
        ["next 7 days", "range 2026-12-03..2026-12-09"],
        ["2 weeks ago", "day 2026-11-19"],
        ["3 days ago", "day 2026-11-30"],
        ["in 10 days", "day 2026-12-13"],
        ["10 days from now", "day 2026-12-13"],
        ["this week", "range 2026-11-29..2026-12-05"],
        ["next week", "range 2026-12-06..2026-12-12"],
        ["last month", "month 2026-11"],
        ["this quarter", "quarter 2026-Q4"],
        ["last year", "year 2025"],
        ["end of month", "day 2026-12-31"],
        ["start of next month", "day 2027-01-01"],
        ["friday", "day 2026-11-27"],
        ["last friday", "day 2026-11-27"],
        ["next monday", "day 2026-12-07"],
        ["Feb 9", "day 2026-02-09"],
        ["February 9th", "day 2026-02-09"],
        ["Feb 9, 2027", "day 2027-02-09"],
        ["9 Feb 2027", "day 2027-02-09"],
        ["Feb 9 – Mar 1", "range 2026-02-09..2026-03-01"],
        ["Feb 9 to Mar 1", "range 2026-02-09..2026-03-01"],
        ["from Feb 9 to Mar 1", "range 2026-02-09..2026-03-01"],
        ["between Feb 9 and Mar 1", "range 2026-02-09..2026-03-01"],
        ["Dec 20 – Jan 5", "range 2025-12-20..2026-01-05"],
        ["since Feb 9", "from 2026-02-09"],
        ["until end of month", "until 2026-12-31"],
        ["05/26/2026", "day 2026-05-26"],
        ["26/05/2026", "day 2026-05-26"],
        ["2027-02-09", "day 2027-02-09"],
        ["December", "month 2026-12"],
        ["Feb", "month 2026-02"],
        ["Q4", "quarter 2026-Q4"],
        ["2026", "year 2026"],
        ["20 بهمن 1405", "day 2027-02-09"],
        ["1405/11/20", "day 2027-02-09"],
        ["Feb 30", "error dayNeverInMonth"],
    ],
    { calendar: "gregorian" },
);

describe("bounds", () => {
    const today = new Date(2026, 11, 3);
    it("rejects a day before the minimum and names the bound", () => {
        const result = parse("دیروز", { min: today });
        expect(result).toMatchObject({ ok: false, error: { code: "beforeMin", bound: "1405-09-12" } });
    });
    it("accepts the minimum itself", () => {
        expect(outcome(parse("امروز", { min: today }))).toBe("day 1405-09-12");
    });
    it("rejects a day after the maximum", () => {
        expect(parse("فردا", { max: today })).toMatchObject({ ok: false, error: { code: "afterMax", bound: "1405-09-12" } });
    });
    it("rejects a range that runs past the maximum", () => {
        expect(outcome(parse("۱ آبان – 20 بهمن", { max: today, accept: ACCEPT_RANGE }))).toBe("error afterMax");
    });
    it("offers the in-bounds reading when the preferred one is out of bounds", () => {
        const result = parse("20 بهمن", { min: today });
        expect(result.ok).toBe(false);
        expect(result.alternatives.map(short)).toEqual(["day 1405-11-20"]);
    });
});

describe("alternatives for ambiguous input", () => {
    const alternatives = (text: string, options: Options = {}) => parse(text, options).alternatives.map(short);

    it("offers the other year for a day with no year", () => {
        expect(alternatives("20 بهمن")).toEqual(["day 1405-11-20"]);
        expect(alternatives("20 بهمن", { prefer: "future" })).toEqual(["day 1404-11-20"]);
    });
    it("offers the previous year for the owner's range", () => {
        expect(alternatives("۱۳ آبان – 20 بهمن")).toEqual(["range 1404-08-13..1404-11-20"]);
    });
    it("offers the other order for month/day typed without a year", () => {
        expect(alternatives("5/6")).toContain("day 1405-06-05");
        expect(outcome(parse("5/6"))).toBe("day 1405-05-06");
    });
    it("offers the next occurrence of a weekday", () => {
        expect(alternatives("شنبه")).toEqual(["day 1405-09-14"]);
    });
    it("offers nothing for an exact date", () => {
        expect(alternatives("۲۰ بهمن ۱۴۰۵")).toEqual([]);
        expect(alternatives("امروز")).toEqual([]);
    });
    it("drops readings too far from today to be meant", () => {
        expect(alternatives("بین ۱ و ۱۰ آذر")).toEqual([]);
    });
    it("suggests the clamped last day for a day the month lacks", () => {
        expect(alternatives("۳۰ اسفند ۱۴۰۴")).toEqual(["day 1404-12-29"]);
    });
    it("completes a half-typed month name", () => {
        expect(alternatives("20 به")).toEqual(["day 1404-11-20"]);
        expect(outcome(parse("۱۰ تا ۲۰ اسف"))).toBe("range 1404-12-10..1404-12-20");
    });
    it("completes a half-typed keyword", () => {
        expect(alternatives("دیرو")).toEqual(["day 1405-09-11"]);
        expect(alternatives("3 روز پی")).toEqual(["day 1405-09-09"]);
    });
    it("offers the first and last day when one day is needed", () => {
        expect(alternatives("بهمن", { accept: ACCEPT_SINGLE })).toEqual(["day 1404-11-01", "day 1404-11-30"]);
    });
    it("flags a swapped range", () => {
        const result = parse("۲۰ بهمن تا ۱۰ بهمن");
        expect(result.ok && result.swapped).toBe(true);
        const forward = parse("۱۰ تا ۲۰ بهمن");
        expect(forward.ok && forward.swapped).toBe(false);
    });
});

describe("error details", () => {
    it("names the day, month and year that do not exist", () => {
        expect(parse("۳۰ اسفند ۱۴۰۴")).toMatchObject({
            ok: false,
            error: { code: "dayOutOfMonth", day: 30, month: { calendar: "jalali", month: 12 }, year: 1404 },
        });
    });
    it("names the month for a day no year has", () => {
        expect(parse("۳۱ اسفند")).toMatchObject({
            ok: false,
            error: { code: "dayNeverInMonth", day: 31, month: { calendar: "jalali", month: 12 } },
        });
    });
    it("names the impossible month", () => {
        expect(parse("1405/13/01")).toMatchObject({ ok: false, error: { code: "badMonth", month: 13 } });
    });
});

describe("normalisation", () => {
    it.each([
        ["۲۰ام بهمن", "20 بهمن"],
        ["سه‌شنبهٔ آینده", "wd2 اینده"],
        ["بیست و یکم", "21"],
        ["هفته‌ی پیش", "هفته پیش"],
        ["آبان", "ابان"],
        ["اردی‌بهشت", "اردیبهشت"],
        ["20th Feb", "20 feb"],
        ["۱ آبان—۲۰ بهمن", "1 ابان – 20 بهمن"],
        ["كيك", "کیک"],
    ])("%s → %s", (input, expected) => {
        expect(canonicalize(input)).toBe(expected);
    });
});

describe("describe and canonical text", () => {
    it.each<[SmartValue, string]>([
        [{ kind: "day", day: "1405-11-20" }, "۲۰ بهمن ۱۴۰۵ — سه‌شنبه"],
        [{ kind: "day", day: "1405-09-12" }, "۱۲ آذر ۱۴۰۵ — پنجشنبه"],
        [{ kind: "range", start: "1405-08-13", end: "1405-11-20" }, "۱۳ آبان – ۲۰ بهمن ۱۴۰۵ · ۹۸ روز"],
        [{ kind: "range", start: "1405-11-10", end: "1405-11-20" }, "۱۰ – ۲۰ بهمن ۱۴۰۵ · ۱۱ روز"],
        [{ kind: "range", start: "1404-12-20", end: "1405-01-10" }, "۲۰ اسفند ۱۴۰۴ – ۱۰ فروردین ۱۴۰۵ · ۲۰ روز"],
        [{ kind: "from", start: "1405-11-10" }, "از ۱۰ بهمن ۱۴۰۵"],
        [{ kind: "until", end: "1405-09-30" }, "تا ۳۰ آذر ۱۴۰۵"],
        [
            { kind: "period", granularity: "month", value: "1405-11", start: "1405-11-01", end: "1405-11-30" },
            "بهمن ۱۴۰۵ · ۳۰ روز",
        ],
        [
            { kind: "period", granularity: "quarter", value: "1405-Q3", start: "1405-07-01", end: "1405-09-30" },
            "پاییز ۱۴۰۵ · ۹۰ روز",
        ],
        [{ kind: "period", granularity: "year", value: "1403", start: "1403-01-01", end: "1403-12-30" }, "سال ۱۴۰۳ · ۳۶۶ روز"],
    ])("fa: %j → %s", (value, expected) => {
        expect(describeSmartValue(value, "jalali", "fa")).toBe(expected);
    });

    it("describes English Gregorian values", () => {
        expect(describeSmartValue({ kind: "day", day: "2027-02-09" }, "gregorian", "en")).toBe("February 9, 2027 — Tuesday");
        expect(describeSmartValue({ kind: "range", start: "2026-02-09", end: "2026-03-01" }, "gregorian", "en")).toBe(
            "February 9 – March 1, 2026 · 21 days",
        );
    });

    it("describes Jalali values in English", () => {
        expect(describeSmartValue({ kind: "day", day: "1405-11-20" }, "jalali", "en")).toBe("20 Bahman 1405 — Tuesday");
    });

    const roundTrip: [string, Options][] = [
        ["۱۳ آبان – 20 بهمن", {}],
        ["۱۰ تا ۲۰ بهمن", {}],
        ["۲۰ اسفند تا ۱۰ فروردین", {}],
        ["20 بهمن", {}],
        ["بهمن", {}],
        ["این فصل", {}],
        ["نیمسال دوم ۱۴۰۴", {}],
        ["۱۴۰۴", {}],
        ["از ۱۰ بهمن", {}],
        ["تا آخر ماه", {}],
        ["این هفته", {}],
        ["بهمن", { accept: ACCEPT_RANGE }],
        ["۱۴۰۳", { accept: ACCEPT_RANGE }],
        ["20 بهمن", { prefer: "future" }],
        ["Feb 9 – Mar 1", { calendar: "gregorian" }],
        ["Feb 9", { calendar: "gregorian" }],
        ["this quarter", { calendar: "gregorian" }],
        ["H1", { calendar: "gregorian" }],
        ["2026", { calendar: "gregorian" }],
        ["20 بهمن", { locale: "en" }],
        ["۱۰ تا ۲۰ بهمن", { locale: "en" }],
    ];
    it.each(roundTrip)("canonical text of %s parses back to the same value (%j)", (input, options) => {
        const first = parse(input, options);
        expect(first.ok).toBe(true);
        if (!first.ok) return;
        const calendar = options.calendar ?? "jalali";
        const locale = options.locale ?? (calendar === "gregorian" ? "en" : "fa");
        const text = formatSmartValue(first.value, calendar, locale);
        const second = parse(text, options);
        expect(second.ok && short(second.value)).toBe(short(first.value));
    });
});
