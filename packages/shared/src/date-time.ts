/**
 * Headless date + time logic behind every date / time picker in Calibra: the operator panels'
 * dialog pickers (`@calibra/panel-kit`) and the Composer editor's date-time field (`apps/web`).
 * No UI, no React, no Tailwind — calendar maths, keyboard moves, time parsing, shop-zone wall time
 * ↔ UTC instants, display formatting and presets.
 *
 * Value shapes (these never change at a call site, so storage and API contracts stay put):
 * - a **day** is a Gregorian ISO day `YYYY-MM-DD` (ASCII), whatever calendar the picker shows;
 * - a **time of day** is `HH:MM` (24h, ASCII), `24:00` only when a caller opts into end-of-day;
 * - an **instant** is an ISO-8601 UTC string; it is picked and shown as wall time in the shop's zone
 *   ({@link SHOP_TIME_ZONE}), never the browser's, so "14:30" in Tehran stores and redisplays 14:30
 *   whatever zone the operator's laptop is set to.
 *
 * Jalali ↔ Gregorian conversion reuses `@mohammadxali/jalaali-js` (the same library as
 * `@calibra/shared/jalali`). Persian digits appear only in display strings.
 */

import { isValidJalaaliDate, jalaaliMonthLength, toGregorian, toJalaali } from "@mohammadxali/jalaali-js";

import { toEnglishDigits, toPersianDigits } from "./digits";

export type CalendarSystem = "jalali" | "gregorian";

/** A calendar month in some calendar system; `month` is 1-based. */
export interface YearMonth {
    year: number;
    month: number;
}

/** A day in some calendar system; `month` and `day` are 1-based. */
export interface DayParts extends YearMonth {
    day: number;
}

/** Inclusive bounds on selectable days, as ISO days. */
export interface DayBounds {
    min?: string | null;
    max?: string | null;
}

/**
 * The shop's wall-clock zone. Calibra serves Iranian shops; the API, the storefront and the
 * billing console all read times in Tehran, so pickers do too.
 */
export const SHOP_TIME_ZONE = "Asia/Tehran";

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

/** The calendar a locale reads dates in: Jalali for Persian, Gregorian otherwise. */
export function calendarForLocale(locale: string): CalendarSystem {
    return locale === "fa" ? "jalali" : "gregorian";
}

/** The weekday a month grid starts on (0 = Sunday … 6 = Saturday): Saturday for Jalali, Sunday for Gregorian. */
export function weekStartFor(calendar: CalendarSystem): number {
    return calendar === "jalali" ? 6 : 0;
}

/** Whether `value` is a real Gregorian ISO day (`2026-02-30` is not). */
export function isIsoDay(value: string | null | undefined): value is string {
    if (typeof value !== "string") return false;
    const match = ISO_DAY.exec(value);
    if (match === null) return false;
    const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
    const date = new Date(Date.UTC(y, m - 1, d));
    return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

function utcOf(ymd: string): number {
    return Date.parse(`${ymd}T00:00:00Z`);
}

function isoOfUtc(ms: number): string {
    return new Date(ms).toISOString().slice(0, 10);
}

/** `ymd + days` (negative goes back). */
export function addDays(ymd: string, days: number): string {
    return isoOfUtc(utcOf(ymd) + days * DAY_MS);
}

/** Whole days from `from` to `to`, positive when `to` is later. */
export function daysBetween(from: string, to: string): number {
    return Math.round((utcOf(to) - utcOf(from)) / DAY_MS);
}

/** The weekday of an ISO day (0 = Sunday … 6 = Saturday). */
export function weekdayOf(ymd: string): number {
    return new Date(utcOf(ymd)).getUTCDay();
}

/** An ISO day as parts in `calendar`; `null` for anything that is not a real ISO day. */
export function isoDayToParts(ymd: string, calendar: CalendarSystem): DayParts | null {
    if (!isIsoDay(ymd)) return null;
    const [y, m, d] = ymd.split("-").map(Number) as [number, number, number];
    if (calendar === "gregorian") return { year: y, month: m, day: d };
    const j = toJalaali(y, m, d);
    return { year: j.jy, month: j.jm, day: j.jd };
}

/** Parts in `calendar` as an ISO day; `null` when the parts name no real day. */
export function partsToIsoDay(parts: DayParts, calendar: CalendarSystem): string | null {
    const { year, month, day } = parts;
    if (![year, month, day].every(Number.isInteger)) return null;
    if (calendar === "jalali") {
        if (!isValidJalaaliDate(year, month, day)) return null;
        const g = toGregorian(year, month, day);
        return `${pad4(g.gy)}-${pad2(g.gm)}-${pad2(g.gd)}`;
    }
    const iso = `${pad4(year)}-${pad2(month)}-${pad2(day)}`;
    return isIsoDay(iso) ? iso : null;
}

/** Days in a month of `calendar`. */
export function monthLength({ year, month }: YearMonth, calendar: CalendarSystem): number {
    if (calendar === "jalali") return jalaaliMonthLength(year, month);
    return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** The month `delta` months from `ym` (either direction, across years). */
export function shiftMonth({ year, month }: YearMonth, delta: number): YearMonth {
    const index = year * 12 + (month - 1) + delta;
    return { year: Math.floor(index / 12), month: (((index % 12) + 12) % 12) + 1 };
}

/** The month of `calendar` that contains `ymd`. */
export function monthOf(ymd: string, calendar: CalendarSystem): YearMonth {
    const parts = isoDayToParts(ymd, calendar);
    if (parts === null) throw new RangeError(`Not an ISO day: ${ymd}`);
    return { year: parts.year, month: parts.month };
}

/** The first day of `ym` as an ISO day. */
export function firstDayOfMonth(ym: YearMonth, calendar: CalendarSystem): string {
    return partsToIsoDay({ ...ym, day: 1 }, calendar)!;
}

/** The last day of `ym` as an ISO day. */
export function lastDayOfMonth(ym: YearMonth, calendar: CalendarSystem): string {
    return partsToIsoDay({ ...ym, day: monthLength(ym, calendar) }, calendar)!;
}

/** One cell of a month grid: a day of the month, or `null` padding before the first day. */
export type MonthGridCell = { ymd: string; day: number } | null;

/**
 * The month as rows of 7 cells starting on the calendar's week start. Leading cells before the
 * first day and trailing cells after the last are `null`, so every row is full.
 */
export function monthGrid(ym: YearMonth, calendar: CalendarSystem): MonthGridCell[][] {
    const first = firstDayOfMonth(ym, calendar);
    const length = monthLength(ym, calendar);
    const lead = (weekdayOf(first) - weekStartFor(calendar) + 7) % 7;
    const cells: MonthGridCell[] = Array.from({ length: lead }, () => null);
    for (let i = 0; i < length; i++) cells.push({ ymd: addDays(first, i), day: i + 1 });
    while (cells.length % 7 !== 0) cells.push(null);
    const rows: MonthGridCell[][] = [];
    for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));
    return rows;
}

/** Whether `ymd` falls outside `bounds`. */
export function isDayOutOfBounds(ymd: string, bounds: DayBounds = {}): boolean {
    if (bounds.min && ymd < bounds.min) return true;
    if (bounds.max && ymd > bounds.max) return true;
    return false;
}

/** `ymd` pulled inside `bounds`. */
export function clampDay(ymd: string, bounds: DayBounds = {}): string {
    if (bounds.min && ymd < bounds.min) return bounds.min;
    if (bounds.max && ymd > bounds.max) return bounds.max;
    return ymd;
}

/** Keys a calendar grid moves focus with. */
export type GridKey = "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown" | "Home" | "End" | "PageUp" | "PageDown";

const GRID_KEYS = new Set<string>(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"]);

/** Whether a `KeyboardEvent.key` moves focus in a calendar grid. */
export function isGridKey(key: string): key is GridKey {
    return GRID_KEYS.has(key);
}

/**
 * Where focus goes from `ymd` on `key` (the WAI-ARIA date grid pattern): arrows move a day / week
 * (left and right follow the reading direction, so in RTL ArrowLeft is the next day), Home / End
 * jump to the week's first / last day, PageUp / PageDown a month (a year with `shift`), keeping the
 * day of month where the target month has it. The result is clamped to `bounds`.
 */
export function moveFocus(
    ymd: string,
    key: GridKey,
    options: { calendar: CalendarSystem; dir?: "ltr" | "rtl"; shift?: boolean; bounds?: DayBounds },
): string {
    const { calendar, dir = "ltr", shift = false, bounds } = options;
    const forward = dir === "rtl" ? -1 : 1;
    let next = ymd;
    if (key === "ArrowRight") next = addDays(ymd, forward);
    else if (key === "ArrowLeft") next = addDays(ymd, -forward);
    else if (key === "ArrowDown") next = addDays(ymd, 7);
    else if (key === "ArrowUp") next = addDays(ymd, -7);
    else if (key === "Home") next = addDays(ymd, -((weekdayOf(ymd) - weekStartFor(calendar) + 7) % 7));
    else if (key === "End") next = addDays(ymd, 6 - ((weekdayOf(ymd) - weekStartFor(calendar) + 7) % 7));
    else next = shiftDayByMonths(ymd, (key === "PageDown" ? 1 : -1) * (shift ? 12 : 1), calendar);
    return clampDay(next, bounds);
}

/** `ymd` moved `months` months in `calendar`, its day of month clamped to the target month's length. */
export function shiftDayByMonths(ymd: string, months: number, calendar: CalendarSystem): string {
    const parts = isoDayToParts(ymd, calendar)!;
    const target = shiftMonth(parts, months);
    return partsToIsoDay({ ...target, day: Math.min(parts.day, monthLength(target, calendar)) }, calendar)!;
}

/* ───────────────────────────── Time of day ───────────────────────────── */

export interface TimeOfDay {
    hour: number;
    minute: number;
}

/**
 * A typed time of day → parts, forgiving the way people type: Persian / Arabic-Indic digits,
 * `14:30`, `14.30`, `14٫30`, `۱۴:۳۰`, `1430`, `930` (= 09:30), `9` (= 09:00). 24-hour only — an
 * AM/PM suffix is not accepted. `24:00` parses only with `allowEndOfDay`. `null` for anything else.
 */
export function parseTime(input: string | null | undefined, options: { allowEndOfDay?: boolean } = {}): TimeOfDay | null {
    if (input === null || input === undefined) return null;
    const text = toEnglishDigits(input)
        .trim()
        .replace(/[٫.،,\s]/g, ":");
    if (text === "") return null;
    let hour: number;
    let minute: number;
    const separated = /^(\d{1,2}):(\d{1,2})$/.exec(text);
    if (separated !== null) {
        hour = Number(separated[1]);
        minute = Number(separated[2]);
        if (separated[2]!.length === 1) return null;
    } else if (/^\d{1,2}$/.test(text)) {
        hour = Number(text);
        minute = 0;
    } else if (/^\d{3,4}$/.test(text)) {
        hour = Number(text.slice(0, -2));
        minute = Number(text.slice(-2));
    } else {
        return null;
    }
    if (hour === 24 && minute === 0 && options.allowEndOfDay === true) return { hour, minute };
    if (hour > 23 || minute > 59) return null;
    return { hour, minute };
}

/** Parts → the stored `HH:MM`. */
export function formatTimeValue({ hour, minute }: TimeOfDay): string {
    return `${pad2(hour)}:${pad2(minute)}`;
}

/** A stored `HH:MM` → parts (`null` when it is not one). */
export function timeValueToParts(value: string | null | undefined, options: { allowEndOfDay?: boolean } = {}): TimeOfDay | null {
    if (typeof value !== "string" || !/^\d{2}:\d{2}$/.test(value)) return null;
    return parseTime(value, options);
}

/** Minutes since midnight for a stored `HH:MM` (`24:00` → 1440); `null` when it is not one. */
export function minutesOfDay(value: string): number | null {
    const parts = timeValueToParts(value, { allowEndOfDay: true });
    return parts === null ? null : parts.hour * 60 + parts.minute;
}

/** Minute choices for a picker: every `step` minutes from `:00`. */
export function minuteSteps(step = 5): number[] {
    const safe = Math.min(60, Math.max(1, Math.floor(step)));
    return Array.from({ length: Math.ceil(60 / safe) }, (_, i) => i * safe);
}

/* ───────────────────────────── Zones ───────────────────────────── */

const zoneFormatters = new Map<string, Intl.DateTimeFormat>();

function zoneFormatter(timeZone: string): Intl.DateTimeFormat {
    let formatter = zoneFormatters.get(timeZone);
    if (formatter === undefined) {
        formatter = new Intl.DateTimeFormat("en-US", {
            timeZone,
            hourCycle: "h23",
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
        });
        zoneFormatters.set(timeZone, formatter);
    }
    return formatter;
}

/** The wall-clock fields of `ms` in `timeZone`. */
function wallFields(ms: number, timeZone: string): [number, number, number, number, number, number] {
    const get = (parts: Intl.DateTimeFormatPart[], type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
    const parts = zoneFormatter(timeZone).formatToParts(new Date(ms));
    return [
        get(parts, "year"),
        get(parts, "month"),
        get(parts, "day"),
        get(parts, "hour") % 24,
        get(parts, "minute"),
        get(parts, "second"),
    ];
}

/** The zone's offset from UTC at instant `ms`, in milliseconds (Tehran: +3h30m). */
function zoneOffset(ms: number, timeZone: string): number {
    const [y, mo, d, h, mi, s] = wallFields(ms, timeZone);
    return Date.UTC(y, mo - 1, d, h, mi, s) - Math.floor(ms / 1000) * 1000;
}

/** A wall-clock day + time in `timeZone`. */
export interface WallTime {
    /** ISO day `YYYY-MM-DD`. */
    ymd: string;
    /** `HH:MM`. */
    time: string;
}

/**
 * Wall time in `timeZone` → the UTC instant as an ISO string (two passes, so a zone with DST lands on
 * the offset in force at that wall time). `null` for malformed input.
 */
export function wallTimeToIso({ ymd, time }: WallTime, timeZone: string = SHOP_TIME_ZONE): string | null {
    const parts = timeValueToParts(time);
    if (!isIsoDay(ymd) || parts === null) return null;
    const [y, m, d] = ymd.split("-").map(Number) as [number, number, number];
    const asUtc = Date.UTC(y, m - 1, d, parts.hour, parts.minute);
    const first = asUtc - zoneOffset(asUtc, timeZone);
    return new Date(asUtc - zoneOffset(first, timeZone)).toISOString();
}

/** A UTC instant → its wall time in `timeZone`; `null` for an unparseable instant. */
export function isoToWallTime(iso: string | null | undefined, timeZone: string = SHOP_TIME_ZONE): WallTime | null {
    if (!iso) return null;
    const ms = Date.parse(iso);
    if (Number.isNaN(ms)) return null;
    const [y, mo, d, h, mi] = wallFields(ms, timeZone);
    return { ymd: `${pad4(y)}-${pad2(mo)}-${pad2(d)}`, time: `${pad2(h)}:${pad2(mi)}` };
}

/** Today's ISO day in `timeZone`. */
export function todayIn(timeZone: string = SHOP_TIME_ZONE, now: Date | number = Date.now()): string {
    return isoToWallTime(new Date(now).toISOString(), timeZone)!.ymd;
}

/* ───────────────────────────── Display ───────────────────────────── */

const JALALI_MONTHS_FA = [
    "فروردین",
    "اردیبهشت",
    "خرداد",
    "تیر",
    "مرداد",
    "شهریور",
    "مهر",
    "آبان",
    "آذر",
    "دی",
    "بهمن",
    "اسفند",
] as const;

const JALALI_MONTHS_EN = [
    "Farvardin",
    "Ordibehesht",
    "Khordad",
    "Tir",
    "Mordad",
    "Shahrivar",
    "Mehr",
    "Aban",
    "Azar",
    "Dey",
    "Bahman",
    "Esfand",
] as const;

const GREGORIAN_MONTHS_EN = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
] as const;

const GREGORIAN_MONTHS_FA = [
    "ژانویه",
    "فوریه",
    "مارس",
    "آوریل",
    "مه",
    "ژوئن",
    "ژوئیه",
    "اوت",
    "سپتامبر",
    "اکتبر",
    "نوامبر",
    "دسامبر",
] as const;

/** Weekday names indexed by `Date#getUTCDay()` (Sunday first). */
const WEEKDAYS_FA = ["یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنجشنبه", "جمعه", "شنبه"] as const;
const WEEKDAYS_FA_NARROW = ["ی", "د", "س", "چ", "پ", "ج", "ش"] as const;
const WEEKDAYS_EN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
const WEEKDAYS_EN_SHORT = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"] as const;

function isPersian(locale: string): boolean {
    return locale === "fa" || locale.startsWith("fa-");
}

/** ASCII digits in `text` as Persian digits under `fa`; unchanged otherwise. */
export function localizeDigits(text: string | number, locale: string): string {
    return isPersian(locale) ? toPersianDigits(text) : String(text);
}

/** A month's name in `calendar`, in the locale's language. */
export function monthName(month: number, calendar: CalendarSystem, locale: string): string {
    const index = month - 1;
    if (calendar === "jalali") return (isPersian(locale) ? JALALI_MONTHS_FA : JALALI_MONTHS_EN)[index] ?? "";
    return (isPersian(locale) ? GREGORIAN_MONTHS_FA : GREGORIAN_MONTHS_EN)[index] ?? "";
}

/** A month grid's caption: «آذر ۱۴۰۵» / "December 2026". */
export function monthTitle(ym: YearMonth, calendar: CalendarSystem, locale: string): string {
    return `${monthName(ym.month, calendar, locale)} ${localizeDigits(ym.year, locale)}`;
}

/**
 * The grid's weekday headers in grid order (starting on the calendar's week start): narrow labels
 * plus the full name for screen readers.
 */
export function weekdayHeaders(calendar: CalendarSystem, locale: string): { short: string; long: string }[] {
    const start = weekStartFor(calendar);
    return Array.from({ length: 7 }, (_, i) => {
        const day = (start + i) % 7;
        return isPersian(locale)
            ? { short: WEEKDAYS_FA_NARROW[day]!, long: WEEKDAYS_FA[day]! }
            : { short: WEEKDAYS_EN_SHORT[day]!, long: WEEKDAYS_EN[day]! };
    });
}

/**
 * An ISO day for display in `calendar` (default: the locale's): «۱۰ آذر ۱۴۰۵» / "1 December 2026".
 * `weekday` prefixes the weekday name («چهارشنبه ۱۰ آذر ۱۴۰۵»). Empty string for a malformed day.
 */
export function formatDay(ymd: string, locale: string, options: { calendar?: CalendarSystem; weekday?: boolean } = {}): string {
    const calendar = options.calendar ?? calendarForLocale(locale);
    const parts = isoDayToParts(ymd, calendar);
    if (parts === null) return "";
    const day = `${localizeDigits(parts.day, locale)} ${monthName(parts.month, calendar, locale)} ${localizeDigits(parts.year, locale)}`;
    if (options.weekday !== true) return day;
    const name = (isPersian(locale) ? WEEKDAYS_FA : WEEKDAYS_EN)[weekdayOf(ymd)];
    return isPersian(locale) ? `${name} ${day}` : `${name}, ${day}`;
}

/** A stored `HH:MM` for display: «۱۴:۳۰» under `fa`, "14:30" otherwise (24h either way). */
export function formatTime(time: string, locale: string): string {
    return localizeDigits(time, locale);
}

/**
 * An instant for display as wall time in `timeZone`: «۱۰ آذر ۱۴۰۵، ۱۴:۳۰» / "1 December 2026, 14:30".
 * Empty string for an unparseable instant.
 */
export function formatDateTime(
    iso: string | null | undefined,
    locale: string,
    options: { timeZone?: string; calendar?: CalendarSystem } = {},
): string {
    const wall = isoToWallTime(iso, options.timeZone ?? SHOP_TIME_ZONE);
    if (wall === null) return "";
    const separator = isPersian(locale) ? "، " : ", ";
    return `${formatDay(wall.ymd, locale, { calendar: options.calendar })}${separator}${formatTime(wall.time, locale)}`;
}

/* ───────────────────────────── Presets + rules ───────────────────────────── */

export type DayPresetKey = "today" | "tomorrow" | "next_week" | "end_of_month";

/** Quick-pick days relative to `today` (an ISO day): today, tomorrow, +1 week, the last day of this month. */
export function dayPresets(today: string, calendar: CalendarSystem): { key: DayPresetKey; ymd: string }[] {
    return [
        { key: "today", ymd: today },
        { key: "tomorrow", ymd: addDays(today, 1) },
        { key: "next_week", ymd: addDays(today, 7) },
        { key: "end_of_month", ymd: lastDayOfMonth(monthOf(today, calendar), calendar) },
    ];
}

/** Whether a window is acceptable: when both ends are set, the end is strictly after the start. */
export function windowProblem(start: string | null | undefined, end: string | null | undefined): "order" | null {
    if (!start || !end) return null;
    const a = Date.parse(start);
    const b = Date.parse(end);
    if (Number.isNaN(a) || Number.isNaN(b)) return null;
    return b <= a ? "order" : null;
}

function pad2(n: number): string {
    return String(n).padStart(2, "0");
}

function pad4(n: number): string {
    return String(n).padStart(4, "0");
}
