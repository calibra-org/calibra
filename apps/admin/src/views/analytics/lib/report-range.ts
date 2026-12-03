import type { Locale } from "@raayti/shared/i18n";

import { getDateLib, startOfQuarter, toGregorianISO } from "#/components/ui/date-picker/date-lib";
import type { Calendar } from "#/components/ui/date-picker/types";
import { formatWithPattern } from "#/lib/format";

import { STORE_TIME_ZONE, todayIn } from "./default-window";

/**
 * The analytics report window: a bounded range of shop days, both ends inclusive.
 *
 * Every windowed report (overview, revenue, orders, products, categories, coupons, taxes, audience,
 * map) reads one window from the URL. It is either a preset that resolves against today in Tehran
 * on every visit (a shared «۳۰ روز اخیر» link means the last 30 days when it is opened) or a custom
 * pair of days. Days travel as Gregorian `YYYY-MM-DD`; the API reads them as Tehran shop days and
 * includes the whole last day, so `from === to` is one whole day — never an empty window.
 */

export const RANGE_PRESETS = [
    "today",
    "yesterday",
    "last7",
    "last30",
    "thisMonth",
    "lastMonth",
    "thisQuarter",
    "thisYear",
] as const;
export type RangePreset = (typeof RANGE_PRESETS)[number];
export type RangeKey = RangePreset | "custom";

export const DEFAULT_PRESET: RangePreset = "last30";

export type CompareMode = "none" | "previous_period" | "previous_year";
export type IntervalUnit = "day" | "week" | "month";
export type IntervalMode = "auto" | IntervalUnit;

/** An inclusive range of shop days, as Gregorian `YYYY-MM-DD`. */
export interface DayRange {
    from: string;
    to: string;
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A Gregorian `YYYY-MM-DD` as a local-midnight `Date` (the date libs read local components), or `null`. */
export function parseDay(value: string): Date | null {
    const match = DAY.exec(value);
    if (match === null) return null;
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return toGregorianISO(date) === value ? date : null;
}

export function isRangePreset(value: string | null | undefined): value is RangePreset {
    return value !== null && value !== undefined && (RANGE_PRESETS as readonly string[]).includes(value);
}

/** Resolve a preset to its days in the operator's calendar, against today in Tehran. Every preset ends no later than today. */
export function resolvePreset(preset: RangePreset, calendar: Calendar, now: Date = new Date()): DayRange {
    const lib = getDateLib(calendar);
    const today = todayIn(STORE_TIME_ZONE, now);
    const span = (start: Date, end: Date): DayRange => ({ from: toGregorianISO(start), to: toGregorianISO(end) });
    switch (preset) {
        case "today":
            return span(today, today);
        case "yesterday": {
            const yesterday = lib.addDays(today, -1);
            return span(yesterday, yesterday);
        }
        case "last7":
            return span(lib.addDays(today, -6), today);
        case "last30":
            return span(lib.addDays(today, -29), today);
        case "thisMonth":
            return span(lib.startOfMonth(today), today);
        case "lastMonth": {
            const start = lib.startOfMonth(lib.addMonths(lib.startOfMonth(today), -1));
            return span(start, lib.endOfMonth(start));
        }
        case "thisQuarter":
            return span(startOfQuarter(today, lib), today);
        case "thisYear":
            return span(lib.startOfYear(today), today);
    }
}

/** Days in a range, both ends counted (≥ 1 for a valid range). */
export function rangeDays(range: DayRange): number {
    const from = parseDay(range.from);
    const to = parseDay(range.to);
    if (from === null || to === null) return 0;
    return getDateLib("gregorian").differenceInCalendarDays(to, from) + 1;
}

/**
 * The comparison window: `previous_period` is the same number of days right before the window
 * (the 30 days before «۳۰ روز اخیر»); `previous_year` is the same calendar days a year earlier in
 * the operator's calendar (1–30 Azar 1404 for 1–30 Azar 1405).
 */
export function comparisonRange(range: DayRange, mode: CompareMode, calendar: Calendar): DayRange | null {
    if (mode === "none") return null;
    const from = parseDay(range.from);
    const to = parseDay(range.to);
    if (from === null || to === null) return null;
    const lib = getDateLib(calendar);
    if (mode === "previous_period") {
        const days = rangeDays(range);
        const prevTo = lib.addDays(from, -1);
        return { from: toGregorianISO(lib.addDays(prevTo, -(days - 1))), to: toGregorianISO(prevTo) };
    }
    return { from: toGregorianISO(lib.addYears(from, -1)), to: toGregorianISO(lib.addYears(to, -1)) };
}

/** The bucket unit the API picks when none is forced (same thresholds as the API's `resolveInterval`). */
export function autoInterval(days: number): IntervalUnit {
    if (days <= 31) return "day";
    if (days <= 180) return "week";
    return "month";
}

/**
 * Which bucket units read sensibly for a window: a single day has nothing to bucket (no choice
 * shown), weeks need more than a week, months more than a month, and a daily chart stops at a
 * year (365 points is already dense).
 */
export function allowedIntervals(days: number): IntervalUnit[] {
    if (days <= 1) return [];
    const units: IntervalUnit[] = [];
    if (days <= 366) units.push("day");
    if (days > 7) units.push("week");
    if (days > 31) units.push("month");
    return units;
}

/** The unit a chart actually shows: the forced one when it suits the window, else the automatic one. */
export function effectiveInterval(mode: IntervalMode, days: number): IntervalUnit {
    if (mode !== "auto" && allowedIntervals(days).includes(mode)) return mode;
    return autoInterval(days);
}

const SEPARATOR = " – ";

function formatDay(value: string, pattern: string, locale: Locale): string {
    const date = parseDay(value);
    return date === null ? value : formatWithPattern(date, pattern, locale);
}

/**
 * A window in words, in the operator's calendar: «۱۲ آذر ۱۴۰۵» for one day, «۱ آبان – ۳۰ آبان ۱۴۰۵»
 * inside one year, and both years spelled out across a new year.
 */
export function formatRangeLabel(range: DayRange, locale: Locale): string {
    const calendar: Calendar = locale === "fa" ? "jalali" : "gregorian";
    const from = parseDay(range.from);
    const to = parseDay(range.to);
    if (from === null || to === null) return `${range.from}${SEPARATOR}${range.to}`;
    const lib = getDateLib(calendar);
    const full = locale === "fa" ? "d MMMM yyyy" : "MMM d, yyyy";
    if (range.from === range.to) return formatDay(range.from, full, locale);
    if (lib.getYear(from) !== lib.getYear(to)) {
        return `${formatDay(range.from, full, locale)}${SEPARATOR}${formatDay(range.to, full, locale)}`;
    }
    const head = locale === "fa" ? "d MMMM" : "MMM d";
    return `${formatDay(range.from, head, locale)}${SEPARATOR}${formatDay(range.to, full, locale)}`;
}

/** A chart bucket's x-axis tick: the day for daily / weekly buckets, the month name for monthly ones. */
export function formatBucketTick(date: string, interval: IntervalUnit, locale: Locale): string {
    if (interval === "month") return formatDay(date, locale === "fa" ? "MMMM" : "MMM", locale);
    return formatDay(date, locale === "fa" ? "d MMMM" : "MMM d", locale);
}

/**
 * A chart bucket in full for the tooltip and the revenue table: the day, or the days the week /
 * month holds («۱ – ۷ آذر ۱۴۰۵»; a clamped partial month reads as its days, a whole one as «آذر ۱۴۰۵»).
 */
export function formatBucketLabel(date: string, dateEnd: string | undefined, interval: IntervalUnit, locale: Locale): string {
    const end = dateEnd ?? date;
    if (interval === "month") {
        const calendar: Calendar = locale === "fa" ? "jalali" : "gregorian";
        const lib = getDateLib(calendar);
        const start = parseDay(date);
        const last = parseDay(end);
        if (
            start !== null &&
            last !== null &&
            lib.isSameDay(start, lib.startOfMonth(start)) &&
            lib.isSameDay(last, lib.endOfMonth(start))
        ) {
            return formatDay(date, "MMMM yyyy", locale);
        }
    }
    return formatRangeLabel({ from: date, to: end }, locale);
}

/**
 * Tehran's midnight at the start of a shop day, as a UTC instant. Iran has kept UTC+03:30 with no
 * DST since 2022, but older days had DST, so the offset is read from the zone, not assumed.
 */
export function shopDayStart(day: string): Date {
    const match = DAY.exec(day);
    if (match === null) return new Date(Number.NaN);
    const [y, m, d] = [Number(match[1]), Number(match[2]) - 1, Number(match[3])];
    const guess = Date.UTC(y, m, d) - 3.5 * 3_600_000;
    const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: STORE_TIME_ZONE,
        hourCycle: "h23",
        year: "numeric",
        month: "numeric",
        day: "numeric",
        hour: "numeric",
        minute: "numeric",
    }).formatToParts(new Date(guess));
    const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value);
    const wall = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));
    return new Date(guess - (wall - Date.UTC(y, m, d)));
}

/**
 * The window as half-open UTC instants `[first day 00:00, day after the last 00:00)` in Tehran, for
 * endpoints that take timestamps (the regional map).
 */
export function rangeToInstants(range: DayRange): { from: string; to: string } {
    const end = parseDay(range.to);
    const next = end === null ? range.to : toGregorianISO(getDateLib("gregorian").addDays(end, 1));
    return { from: shopDayStart(range.from).toISOString(), to: shopDayStart(next).toISOString() };
}
