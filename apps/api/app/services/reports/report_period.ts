import { Exception } from "@adonisjs/core/exceptions";
import { jalaaliMonthLength, toGregorian, toJalaali } from "@mohammadxali/jalaali-js";
import { DateTime } from "luxon";

import { AUDIENCE_TZ } from "#services/audience/rollup";

/**
 * The report window every `/api/v1/admin/reports/*` endpoint reads.
 *
 * **Shop days.** `date_from` / `date_to` are calendar days in the shop's timezone (Asia/Tehran),
 * both inclusive: `2026-11-22 … 2026-11-22` is the whole of 1 Azar in Tehran, from 00:00 to the
 * next midnight. SQL filters a timestamp with the half-open UTC instants `[start, end)` from
 * {@link periodBounds} and groups it by `(ts AT TIME ZONE tz)::date`, so an order placed at 01:00
 * Tehran belongs to that Tehran day, never the UTC day before. A legacy timestamp
 * (`2026-11-22T23:59:59.999Z`) is read by its date part.
 *
 * **Buckets.** A chart's interval (`day` / `week` / `month`) splits the window into
 * {@link ReportBucket}s that never leave it: weeks run Saturday → Friday (the Iranian week), months
 * are Jalali months under the `jalali` calendar (1 Azar → 30 Azar) and Gregorian months under
 * `gregorian`. A partial first or last bucket is clamped to the window, so its `start` / `end` say
 * exactly which days it holds.
 */

export const REPORT_TZ = AUDIENCE_TZ;

/** The longest window a report accepts (three years and a day): bounded, so no request scans everything. */
export const MAX_REPORT_DAYS = 1_096;

export type ReportCalendar = "jalali" | "gregorian";
export type IntervalUnit = "day" | "week" | "month";

/** An inclusive range of shop days (`YYYY-MM-DD`). */
export interface ReportPeriod {
    from: string;
    to: string;
    days: number;
}

/** One chart bucket: its first and last shop day, both inside the window. */
export interface ReportBucket {
    start: string;
    end: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function invalidRange(): Exception {
    return new Exception("Invalid date range", { status: 422, code: "E_INVALID_REPORT_RANGE" });
}

function parseDay(value: string): DateTime | null {
    const day = value.trim().slice(0, 10);
    if (!DAY.test(day)) return null;
    const parsed = DateTime.fromISO(day, { zone: REPORT_TZ });
    return parsed.isValid ? parsed : null;
}

/** Days from `from` to `to`, both counted. */
function spanDays(from: DateTime, to: DateTime): number {
    return Math.round(to.startOf("day").diff(from.startOf("day"), "days").days) + 1;
}

/** Parse a report window, or `null` when it is unparsable, inverted or longer than {@link MAX_REPORT_DAYS}. */
export function toReportPeriod(fromStr: string, toStr: string): ReportPeriod | null {
    const from = parseDay(fromStr);
    const to = parseDay(toStr);
    if (from === null || to === null || from > to) return null;
    const days = spanDays(from, to);
    if (days > MAX_REPORT_DAYS) return null;
    return { from: from.toISODate()!, to: to.toISODate()!, days };
}

/** {@link toReportPeriod}, answering a 422 `E_INVALID_REPORT_RANGE` instead of `null`. */
export function parseReportPeriod(fromStr: string, toStr: string): ReportPeriod {
    const period = toReportPeriod(fromStr, toStr);
    if (period === null) throw invalidRange();
    return period;
}

/** The comparison window when both bounds are sent; one without the other, or a bad pair, is a 422. */
export function parseComparePeriod(fromStr?: string, toStr?: string): ReportPeriod | null {
    if (fromStr === undefined && toStr === undefined) return null;
    if (fromStr === undefined || toStr === undefined) throw invalidRange();
    return parseReportPeriod(fromStr, toStr);
}

/** The window as half-open UTC instants: `[first day 00:00 Tehran, day after the last 00:00 Tehran)`. */
export function periodBounds(period: Pick<ReportPeriod, "from" | "to">): { start: Date; end: Date } {
    const start = DateTime.fromISO(period.from, { zone: REPORT_TZ }).startOf("day");
    const end = DateTime.fromISO(period.to, { zone: REPORT_TZ }).startOf("day").plus({ days: 1 });
    return { start: start.toUTC().toJSDate(), end: end.toUTC().toJSDate() };
}

/**
 * Bucket granularity when the operator hasn't forced one: daily up to a month, weekly up to half a
 * year, monthly beyond. Keeps a year-long chart at twelve points instead of 365.
 */
export function resolveInterval(days: number, requested?: IntervalUnit | null): IntervalUnit {
    if (requested === "day" || requested === "week" || requested === "month") return requested;
    if (days <= 31) return "day";
    if (days <= 180) return "week";
    return "month";
}

/** Luxon weekday of the first day of the shop week: Saturday. */
const WEEK_START = 6;

/** The last day of the bucket that starts at `day` (before clamping to the window). */
function bucketEnd(day: DateTime, unit: IntervalUnit, calendar: ReportCalendar): DateTime {
    if (unit === "day") return day;
    if (unit === "week") return day.plus({ days: (WEEK_START + 6 - day.weekday + 7) % 7 });
    if (calendar === "gregorian") return day.endOf("month").startOf("day");
    const j = toJalaali(day.year, day.month, day.day);
    const last = toGregorian(j.jy, j.jm, jalaaliMonthLength(j.jy, j.jm));
    return DateTime.fromObject({ year: last.gy, month: last.gm, day: last.gd }, { zone: REPORT_TZ });
}

/** The window's buckets in order, the first and last clamped to the window. */
export function periodBuckets(
    period: Pick<ReportPeriod, "from" | "to">,
    unit: IntervalUnit,
    calendar: ReportCalendar,
): ReportBucket[] {
    const last = DateTime.fromISO(period.to, { zone: REPORT_TZ });
    const buckets: ReportBucket[] = [];
    let cursor = DateTime.fromISO(period.from, { zone: REPORT_TZ });
    while (cursor <= last) {
        const end = DateTime.min(bucketEnd(cursor, unit, calendar), last);
        buckets.push({ start: cursor.toISODate()!, end: end.toISODate()! });
        cursor = end.plus({ days: 1 });
    }
    return buckets;
}

/**
 * Fold per-day rows into the window's buckets: each bucket gets `zero()` plus every day that falls
 * inside it, summed field by field with `add`. Days outside the window are dropped.
 */
export function foldIntoBuckets<T>(
    buckets: ReportBucket[],
    daily: Map<string, T>,
    zero: () => T,
    add: (into: T, day: T) => void,
): Array<{ bucket: ReportBucket; value: T }> {
    return buckets.map((bucket) => {
        const value = zero();
        let cursor = DateTime.fromISO(bucket.start, { zone: REPORT_TZ });
        const end = DateTime.fromISO(bucket.end, { zone: REPORT_TZ });
        while (cursor <= end) {
            const row = daily.get(cursor.toISODate()!);
            if (row !== undefined) add(value, row);
            cursor = cursor.plus({ days: 1 });
        }
        return { bucket, value };
    });
}

/** The window the response echoes, so a client can label exactly what was computed. */
export interface ReportPeriodInfo {
    from: string;
    to: string;
    days: number;
    interval: IntervalUnit;
    calendar: ReportCalendar;
    timezone: string;
    compare_from: string | null;
    compare_to: string | null;
}

export function periodInfo(
    period: ReportPeriod,
    unit: IntervalUnit,
    calendar: ReportCalendar,
    compare: ReportPeriod | null,
): ReportPeriodInfo {
    return {
        from: period.from,
        to: period.to,
        days: period.days,
        interval: unit,
        calendar,
        timezone: REPORT_TZ,
        compare_from: compare?.from ?? null,
        compare_to: compare?.to ?? null,
    };
}
