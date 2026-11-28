import { DateTime } from "luxon";

export type BillingCycle = "monthly" | "yearly";

/**
 * Calendar-date helpers for billing. Every billing date (`current_period_*`, `trial_ends_at`,
 * `due_at`, `paid_on`) is a plain `YYYY-MM-DD` interpreted in `billing_settings.timezone`; these
 * helpers keep that string form end to end so no process timezone ever shifts a date.
 */

/** Today's calendar date in `timezone`, or the injected override (tests, `billing:run --date`). */
export function billingToday(timezone: string, override?: string | null): string {
    if (override) return override;
    return DateTime.now().setZone(timezone).toISODate()!;
}

/**
 * Normalize whatever the pg driver hands back for a `date` column. node-postgres parses `date` into
 * a `Date` at *local* midnight, so the local components are the stored calendar date.
 */
export function toIsoDate(value: unknown): string | null {
    if (value === null || value === undefined) return null;
    if (value instanceof Date) {
        const y = value.getFullYear();
        const m = String(value.getMonth() + 1).padStart(2, "0");
        const d = String(value.getDate()).padStart(2, "0");
        return `${y}-${m}-${d}`;
    }
    if (DateTime.isDateTime(value)) return value.toISODate();
    const text = String(value);
    return text.length >= 10 ? text.slice(0, 10) : text;
}

function parse(date: string): DateTime {
    return DateTime.fromISO(date, { zone: "utc" });
}

/** `date + n days` as `YYYY-MM-DD` (n may be negative). */
export function addDays(date: string, days: number): string {
    return parse(date).plus({ days }).toISODate()!;
}

/**
 * One billing cycle after `date`. Luxon clamps month ends, so Jan 31 + 1 month = Feb 28 (29 in a
 * leap year) and Feb 29 + 1 year = Feb 28.
 */
export function addCycle(date: string, cycle: BillingCycle): string {
    return parse(date)
        .plus(cycle === "yearly" ? { years: 1 } : { months: 1 })
        .toISODate()!;
}

/** Whole days from `from` to `to` (positive when `to` is later). */
export function daysBetween(from: string, to: string): number {
    return Math.round(parse(to).diff(parse(from), "days").days);
}
