import { toEnglishDigits } from "@raayti/shared/digits";
import { dateToJalali, jalaliToDate } from "@raayti/shared/jalali";
import { z } from "zod";

import { toolError } from "../api/errors";

/**
 * Dates and time (`docs/mcp.md` §6.2). Output is `{ iso, jalali, display }`; input is ISO or Jalali
 * (`YYYY-MM-DD`, a year below 1700 is Jalali) with Persian or Arabic digits allowed. A date without
 * a time is the start of that shop day for `from` and its end for `to`. Presets resolve in the shop
 * zone with Jalali months and years; the week starts on Saturday.
 */

/** The shop zone unless the shop context says otherwise. */
export const DEFAULT_TIMEZONE = "Asia/Tehran";

export const dateOutput = z.object({
    iso: z.string(),
    jalali: z.string(),
    display: z.string(),
});
export type DateOut = z.infer<typeof dateOutput>;

export const dateInput = z
    .string()
    .min(8)
    .max(40)
    .describe("ISO date or datetime, or a Jalali date YYYY-MM-DD (year below 1700, e.g. 1405-09-16).");

export const PRESETS = [
    "today",
    "yesterday",
    "this_week",
    "last_7_days",
    "last_30_days",
    "this_month",
    "last_month",
    "this_year",
    "last_year",
] as const;
export type Preset = (typeof PRESETS)[number];
export const presetInput = z.enum(PRESETS);

/** A shop calendar day, Gregorian. */
interface Ymd {
    y: number;
    m: number;
    d: number;
}

const pad = (value: number, width = 2) => String(value).padStart(width, "0");

/** `YYYY-MM-DD` of a Gregorian day. */
export function ymdString(day: Ymd): string {
    return `${pad(day.y, 4)}-${pad(day.m)}-${pad(day.d)}`;
}

function parseYmd(value: string): Ymd {
    const [y, m, d] = value.split("-").map(Number) as [number, number, number];
    return { y, m, d };
}

/** Wall-clock parts of `instant` in `timeZone`. */
function zonedParts(instant: Date, timeZone: string): Ymd & { h: number; mi: number; s: number } {
    const parts = new Intl.DateTimeFormat("en-US", {
        timeZone,
        hourCycle: "h23",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
    }).formatToParts(instant);
    const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? "0");
    return { y: get("year"), m: get("month"), d: get("day"), h: get("hour") % 24, mi: get("minute"), s: get("second") };
}

/** The zone's offset from UTC at `instant`, in milliseconds. */
function offsetMs(instant: Date, timeZone: string): number {
    const p = zonedParts(instant, timeZone);
    const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s);
    return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/** The UTC instant of a wall-clock time in `timeZone`. */
export function zonedToUtc(day: Ymd, time: { h: number; mi: number; s: number; ms?: number }, timeZone: string): Date {
    const guess = Date.UTC(day.y, day.m - 1, day.d, time.h, time.mi, time.s, time.ms ?? 0);
    const first = guess - offsetMs(new Date(guess), timeZone);
    const second = guess - offsetMs(new Date(first), timeZone);
    return new Date(second);
}

/** The shop day `instant` falls on. */
export function shopDay(instant: Date, timeZone: string = DEFAULT_TIMEZONE): string {
    return ymdString(zonedParts(instant, timeZone));
}

/** Add `days` to a `YYYY-MM-DD` day. */
export function addDays(day: string, days: number): string {
    const { y, m, d } = parseYmd(day);
    const date = new Date(Date.UTC(y, m - 1, d + days));
    return ymdString({ y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate() });
}

/** The Jalali `YYYY-MM-DD` of a Gregorian `YYYY-MM-DD` day. */
export function jalaliOf(day: string): string {
    const { y, m, d } = parseYmd(day);
    const j = dateToJalali(new Date(Date.UTC(y, m - 1, d)));
    return `${pad(j.jy, 4)}-${pad(j.jm)}-${pad(j.jd)}`;
}

/** The Gregorian `YYYY-MM-DD` of a Jalali day; out-of-range days clamp to the month's last day. */
export function gregorianOfJalali(jy: number, jm: number, jd: number): string {
    for (let day = jd; day >= 1; day -= 1) {
        try {
            const date = jalaliToDate(jy, jm, day);
            return ymdString({ y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate() });
        } catch {
            /** Past the month's end (Esfand 30 in a common year, day 31 in the second half): step back. */
        }
    }
    throw new RangeError(`Invalid Jalali date: ${jy}/${jm}/${jd}`);
}

function jalaliParts(day: string): { jy: number; jm: number; jd: number } {
    const { y, m, d } = parseYmd(day);
    return dateToJalali(new Date(Date.UTC(y, m - 1, d)));
}

/** Persian display of an instant in the shop zone, e.g. `۱۶ آذر ۱۴۰۵، ۱۴:۰۰`. */
function persianDisplay(instant: Date, timeZone: string, withTime: boolean): string {
    return new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
        timeZone,
        year: "numeric",
        month: "long",
        day: "numeric",
        ...(withTime ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23" as const } : {}),
    }).format(instant);
}

/** An instant (ISO string or `Date`) → `{ iso, jalali, display }` in the shop zone. */
export function dateOut(value: string | Date, timeZone: string = DEFAULT_TIMEZONE): DateOut {
    const instant = typeof value === "string" ? new Date(value) : value;
    if (Number.isNaN(instant.getTime())) return { iso: String(value), jalali: "", display: String(value) };
    return {
        iso: instant.toISOString().replace(/\.\d{3}Z$/, "Z"),
        jalali: jalaliOf(shopDay(instant, timeZone)),
        display: persianDisplay(instant, timeZone, true),
    };
}

/** {@link dateOut}, or `null` for a missing value. */
export function maybeDateOut(value: string | Date | null | undefined, timeZone?: string): DateOut | null {
    return value === null || value === undefined || value === "" ? null : dateOut(value, timeZone);
}

/** A shop day (`YYYY-MM-DD`, Gregorian) → `{ iso, jalali, display }` (no time in the display). */
export function dayOut(day: string, timeZone: string = DEFAULT_TIMEZONE): DateOut {
    const start = zonedToUtc(parseYmd(day), { h: 0, mi: 0, s: 0 }, timeZone);
    return { iso: day, jalali: jalaliOf(day), display: persianDisplay(start, timeZone, false) };
}

const DATE_ONLY = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/;
const DATE_TIME = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/i;

/** The Gregorian day of a parsed `y-m-d` (Jalali when the year is below 1700). */
function toGregorianDay(y: number, m: number, d: number, raw: string): Ymd {
    if (y < 1700) {
        try {
            return parseYmd(gregorianOfJalaliStrict(y, m, d));
        } catch {
            throw toolError("INVALID_INPUT", `${raw} is not a valid Jalali date.`, { fix: "Use YYYY-MM-DD, e.g. 1405-09-16." });
        }
    }
    const date = new Date(Date.UTC(y, m - 1, d));
    if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) {
        throw toolError("INVALID_INPUT", `${raw} is not a valid date.`, { fix: "Use YYYY-MM-DD." });
    }
    return { y, m, d };
}

function gregorianOfJalaliStrict(jy: number, jm: number, jd: number): string {
    const date = jalaliToDate(jy, jm, jd);
    return ymdString({ y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate() });
}

/**
 * Parse a `DateInput` into a UTC instant. `bound` decides what a bare date means: the start of the
 * shop day (`from`) or its last millisecond (`to`).
 */
export function parseDateInput(raw: string, bound: "from" | "to", timeZone: string = DEFAULT_TIMEZONE): Date {
    const value = toEnglishDigits(raw).trim();
    const dateOnly = DATE_ONLY.exec(value);
    if (dateOnly) {
        const day = toGregorianDay(Number(dateOnly[1]), Number(dateOnly[2]), Number(dateOnly[3]), raw);
        return bound === "from"
            ? zonedToUtc(day, { h: 0, mi: 0, s: 0 }, timeZone)
            : new Date(zonedToUtc(parseYmd(addDays(ymdString(day), 1)), { h: 0, mi: 0, s: 0 }, timeZone).getTime() - 1);
    }
    const dateTime = DATE_TIME.exec(value);
    if (dateTime) {
        const day = toGregorianDay(Number(dateTime[1]), Number(dateTime[2]), Number(dateTime[3]), raw);
        const time = { h: Number(dateTime[4]), mi: Number(dateTime[5]), s: Number(dateTime[6] ?? "0") };
        if (time.h > 23 || time.mi > 59 || time.s > 59) {
            throw toolError("INVALID_INPUT", `${raw} has an invalid time.`, { fix: "Use HH:mm between 00:00 and 23:59." });
        }
        const zone = dateTime[7];
        if (zone === undefined) return zonedToUtc(day, time, timeZone);
        const utc = Date.UTC(day.y, day.m - 1, day.d, time.h, time.mi, time.s);
        if (zone.toUpperCase() === "Z") return new Date(utc);
        const sign = zone.startsWith("-") ? -1 : 1;
        const digits = zone.slice(1).replace(":", "");
        const offset = sign * (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2, 4))) * 60_000;
        return new Date(utc - offset);
    }
    throw toolError("INVALID_INPUT", `${raw} is not a date.`, { fix: "Use YYYY-MM-DD (ISO or Jalali) or an ISO datetime." });
}

/** The shop day of a `DateInput` (for report windows, which take whole shop days). */
export function parseDayInput(raw: string, timeZone: string = DEFAULT_TIMEZONE): string {
    return shopDay(parseDateInput(raw, "from", timeZone), timeZone);
}

/** An inclusive range of shop days. */
export interface DayRange {
    from: string;
    to: string;
}

/** The first day of the Jalali month `day` is in. */
function jalaliMonthStart(day: string): string {
    const j = jalaliParts(day);
    return gregorianOfJalali(j.jy, j.jm, 1);
}

/** Resolve a preset to shop days, relative to `now` in the shop zone. */
export function resolvePreset(preset: Preset, now: Date, timeZone: string = DEFAULT_TIMEZONE): DayRange {
    const today = shopDay(now, timeZone);
    switch (preset) {
        case "today":
            return { from: today, to: today };
        case "yesterday": {
            const day = addDays(today, -1);
            return { from: day, to: day };
        }
        case "this_week": {
            const { y, m, d } = parseYmd(today);
            const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
            /** Saturday is day 6; days since the last Saturday. */
            const sinceSaturday = (weekday + 1) % 7;
            return { from: addDays(today, -sinceSaturday), to: today };
        }
        case "last_7_days":
            return { from: addDays(today, -6), to: today };
        case "last_30_days":
            return { from: addDays(today, -29), to: today };
        case "this_month":
            return { from: jalaliMonthStart(today), to: today };
        case "last_month": {
            const end = addDays(jalaliMonthStart(today), -1);
            return { from: jalaliMonthStart(end), to: end };
        }
        case "this_year": {
            const j = jalaliParts(today);
            return { from: gregorianOfJalali(j.jy, 1, 1), to: today };
        }
        case "last_year": {
            const j = jalaliParts(today);
            return { from: gregorianOfJalali(j.jy - 1, 1, 1), to: addDays(gregorianOfJalali(j.jy, 1, 1), -1) };
        }
    }
}

/** Days in an inclusive range. */
export function rangeDays(range: DayRange): number {
    const a = parseYmd(range.from);
    const b = parseYmd(range.to);
    return Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 86_400_000) + 1;
}

/** The range just before `range`, of the same length. */
export function previousPeriod(range: DayRange): DayRange {
    const days = rangeDays(range);
    return { from: addDays(range.from, -days), to: addDays(range.from, -1) };
}

/** The same range one year earlier: Jalali year under the Jalali calendar, Gregorian otherwise. */
export function previousYear(range: DayRange, calendar: "jalali" | "gregorian"): DayRange {
    if (calendar === "gregorian") {
        const shift = (day: string) => {
            const { y, m, d } = parseYmd(day);
            const last = new Date(Date.UTC(y - 1, m, 0)).getUTCDate();
            return ymdString({ y: y - 1, m, d: Math.min(d, last) });
        };
        return { from: shift(range.from), to: shift(range.to) };
    }
    const shift = (day: string) => {
        const j = jalaliParts(day);
        return gregorianOfJalali(j.jy - 1, j.jm, j.jd);
    };
    return { from: shift(range.from), to: shift(range.to) };
}

/** A short label of a range in Jalali, e.g. `1405-09-01 – 1405-09-16`. */
export function rangeLabel(range: DayRange): string {
    const from = jalaliOf(range.from);
    const to = jalaliOf(range.to);
    return from === to ? from : `${from} – ${to}`;
}
