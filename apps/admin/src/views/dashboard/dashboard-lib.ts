import type { Locale } from "@raayti/shared/i18n";

import type { OrderStatus } from "#/lib/types";

/**
 * Pure helpers behind the dashboard: compact money, the status donut's slices, shop-day time labels
 * and chart scales. No React, so `dashboard-lib.test.ts` covers them directly.
 */

/** The shop's day boundary. The API buckets every "today" in this zone, so the labels must too. */
export const SHOP_TZ = "Asia/Tehran";

/** The four windows the date-range picker and the sales trend's switcher offer. */
export const DASHBOARD_RANGES = [7, 14, 30, 90] as const;
export type DashboardRange = (typeof DASHBOARD_RANGES)[number];
export const DEFAULT_RANGE: DashboardRange = 14;

export function isDashboardRange(value: unknown): value is DashboardRange {
    return DASHBOARD_RANGES.includes(Number(value) as DashboardRange);
}

const persianDigits = "۰۱۲۳۴۵۶۷۸۹";

function localeTag(locale: Locale): string {
    return locale === "fa" ? "fa-IR" : "en-US";
}

export type MoneyScale = "thousand" | "million" | "billion" | null;

/**
 * A money figure scaled for a headline: `{ amount: "۱۸٫۴", scale: "million" }` for 18,400,000 toman,
 * so the tile reads «۱۸٫۴ میلیون تومان». `minor` is stored Rial minor units; `baseRatio` converts it
 * to the display currency's major unit (IRT → 10). Under a thousand there is no scale word.
 */
export function scaleMoney(minor: number, baseRatio: number, locale: Locale): { amount: string; scale: MoneyScale } {
    const major = minor / (baseRatio > 0 ? baseRatio : 1);
    const abs = Math.abs(major);
    const steps: { scale: Exclude<MoneyScale, null>; size: number }[] = [
        { scale: "billion", size: 1e9 },
        { scale: "million", size: 1e6 },
        { scale: "thousand", size: 1e3 },
    ];
    const format = (value: number, digits: number) =>
        new Intl.NumberFormat(localeTag(locale), { maximumFractionDigits: digits }).format(value);
    for (const step of steps) {
        if (abs >= step.size) {
            const value = major / step.size;
            return { amount: format(value, Math.abs(value) >= 100 ? 0 : 1), scale: step.scale };
        }
    }
    return { amount: format(major, 0), scale: null };
}

/** The donut's colour per status (design system §2.6): the status pill's tone, via `--chart-status-*`. */
export const STATUS_COLOR: Record<OrderStatus, string> = {
    completed: "hsl(var(--chart-status-completed))",
    processing: "hsl(var(--chart-status-processing))",
    pending: "hsl(var(--chart-status-pending))",
    on_hold: "hsl(var(--chart-status-on-hold))",
    cancelled: "hsl(var(--chart-status-cancelled))",
    failed: "hsl(var(--chart-status-failed))",
    refunded: "hsl(var(--chart-status-refunded))",
    draft: "hsl(var(--chart-status-draft))",
};
export const OTHER_COLOR = "hsl(var(--chart-other))";

export interface DonutSlice {
    key: OrderStatus | "other";
    count: number;
    /** Share of the total, 0–1. */
    share: number;
    color: string;
}

/**
 * At most `max` slices, largest first; anything beyond folds into one «سایر» slice (spec §6.5: small
 * donuts, never more than five meaning colours).
 */
export function donutSlices(rows: { status: string; count: number }[], max = 5): DonutSlice[] {
    const total = rows.reduce((sum, row) => sum + row.count, 0);
    if (total === 0) return [];
    const sorted = rows.filter((row) => row.count > 0).sort((a, b) => b.count - a.count);
    const keep = sorted.length > max ? sorted.slice(0, max - 1) : sorted;
    const rest = sorted.slice(keep.length);
    const slices: DonutSlice[] = keep.map((row) => ({
        key: row.status as OrderStatus,
        count: row.count,
        share: row.count / total,
        color: STATUS_COLOR[row.status as OrderStatus] ?? OTHER_COLOR,
    }));
    if (rest.length > 0) {
        const count = rest.reduce((sum, row) => sum + row.count, 0);
        slices.push({ key: "other", count, share: count / total, color: OTHER_COLOR });
    }
    return slices;
}

/** A whole percentage label with the locale's digits and sign (`۳۷٪`, `37%`). */
export function formatShare(share: number, locale: Locale): string {
    return new Intl.NumberFormat(localeTag(locale), { style: "percent", maximumFractionDigits: 0 }).format(share);
}

/** The calendar day of `instant` in the shop's zone, as `YYYY-MM-DD`. */
export function shopDay(instant: Date): string {
    return new Intl.DateTimeFormat("en-CA", { timeZone: SHOP_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(
        instant,
    );
}

/** `HH:mm` in the shop's zone with the locale's digits. */
export function shopTime(instant: Date, locale: Locale): string {
    return new Intl.DateTimeFormat(localeTag(locale), {
        timeZone: SHOP_TZ,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
    }).format(instant);
}

/** Which relative day an instant falls on, seen from `now`, in shop days. */
export function relativeShopDay(instant: Date, now: Date): "today" | "yesterday" | "earlier" {
    const day = shopDay(instant);
    if (day === shopDay(now)) return "today";
    if (day === shopDay(new Date(now.getTime() - 86_400_000))) return "yesterday";
    return "earlier";
}

/** Today's date in the shop's zone, long form (`۱۲ آذر ۱۴۰۵`, `December 2, 2026`). */
export function shopLongDate(instant: Date, locale: Locale): string {
    return new Intl.DateTimeFormat(locale === "fa" ? "fa-IR-u-ca-persian" : "en-US", {
        timeZone: SHOP_TZ,
        day: "numeric",
        month: "long",
        year: "numeric",
    }).format(instant);
}

/** A short axis / tooltip date for a `YYYY-MM-DD` shop day (`۲۸ آبان`, `Nov 28`). */
export function shortDay(day: string, locale: Locale, withYear = false): string {
    return new Intl.DateTimeFormat(locale === "fa" ? "fa-IR-u-ca-persian" : "en-US", {
        timeZone: "UTC",
        day: "numeric",
        month: "long",
        ...(withYear ? { year: "numeric" } : {}),
    }).format(new Date(`${day}T12:00:00Z`));
}

/** The first visible character of a name, for the initial avatar; `?` when there is none. */
export function initialOf(name: string): string {
    const match = /\p{L}|\p{N}/u.exec(name.trim());
    return match === null ? "?" : match[0].toLocaleUpperCase();
}

/**
 * A "nice" axis maximum and step for values up to `max` with about `ticks` gridlines: 1, 2, 2.5 or
 * 5 times a power of ten, so the labels read as round numbers (۱۰ م، ۲۰ م، ۳۰ م).
 */
export function niceScale(max: number, ticks = 4): { max: number; step: number } {
    if (!(max > 0)) return { max: 1, step: 1 };
    const rough = max / ticks;
    const power = 10 ** Math.floor(Math.log10(rough));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((candidate) => candidate >= rough) ?? 10 * power;
    return { max: Math.ceil(max / step) * step, step };
}

/** Points of a sparkline in a `width × height` box (y grows down); a flat line mid-height when all values are equal. */
export function sparklinePoints(values: number[], width: number, height: number, inset = 2): [number, number][] {
    if (values.length === 0) return [];
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = max - min;
    const stepX = values.length > 1 ? (width - inset * 2) / (values.length - 1) : 0;
    return values.map((value, index) => [
        inset + index * stepX,
        span === 0 ? height / 2 : inset + (1 - (value - min) / span) * (height - inset * 2),
    ]);
}

/** Western digits → the locale's digits (for strings `Intl` did not produce). */
export function localizeDigits(value: string, locale: Locale): string {
    if (locale !== "fa") return value;
    return value.replace(/[0-9]/g, (digit) => persianDigits[Number(digit)] ?? digit);
}
