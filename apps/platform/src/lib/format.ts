/**
 * Display formatters for the console. Money arrives as integer Rial minor units and is always shown
 * in **toman** (Persian digits under `fa`): {@link formatMoneyExact} wherever an operator reconciles
 * an amount, {@link formatMoneyCompact} where space is tight (KPI tiles, revenue columns) with the
 * exact figure one hover away via the `Money` component.
 */

const FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

/** Localize ASCII digits to Persian when rendering under `fa`. */
export function localizeDigits(value: string, locale: string): string {
    if (locale !== "fa") return value;
    return value.replace(/[0-9]/g, (d) => FA_DIGITS[Number(d)]);
}

/** Grouped integer: `1,500` (en) / `۱٬۵۰۰` (fa). Same output as {@link formatGrouped}. */
export function formatNumber(n: number, locale: string): string {
    return formatGrouped(n, locale);
}

/** Percent sign for the locale: the Arabic-script `٪` (U+066A) beside Persian digits, `%` otherwise. */
export function percentSign(locale: string): string {
    return locale === "fa" ? "٪" : "%";
}

/**
 * A count for a KPI readout: {@link formatNumber}, except zero is spelled out under `fa` (`صفر`)
 * because a lone Persian zero (`۰`) is a dot-sized glyph that reads as a blank or a stray mark.
 */
export function formatCount(n: number, locale: string): string {
    if (n === 0 && locale === "fa") return "صفر";
    return formatNumber(n, locale);
}

/**
 * A count inside a small chip (tab counts, legend counts, filter pills). Zero renders as an en dash
 * in both locales: a lone Persian zero (`۰`) in a chip reads as an empty dot, and spelling it out
 * (`صفر`, as KPI tiles do) is too long for a chip. Pair it with muted chip styling.
 */
export function formatChipCount(n: number, locale: string): string {
    if (n === 0) return "–";
    return formatNumber(n, locale);
}

/** Compact magnitude: `47.5B` (en) / `۴۷٫۵ میلیارد` (fa). */
export function formatCompact(n: number, locale: string): string {
    return new Intl.NumberFormat(locale === "fa" ? "fa-IR" : "en-US", { notation: "compact", maximumFractionDigits: 1 }).format(
        n,
    );
}

/** Storage units in both locales, smallest first (decimal steps of 1000). */
const BYTE_UNITS = {
    en: ["B", "KB", "MB", "GB", "TB"],
    fa: ["بایت", "کیلوبایت", "مگابایت", "گیگابایت", "ترابایت"],
} as const;

/**
 * Storage size in decimal units (1 GB = 1,000,000,000 bytes) — the way plan caps are set — so a
 * 1 GB cap reads `1 GB`, not the binary `954 MB`. Under `fa` the digits and the unit are Persian
 * (`۹٫۳ گیگابایت`) and zero is spelled out with its unit (`صفر بایت`), so the figure sits inside
 * Persian text without a Latin unit or a bidi isolate.
 */
export function formatBytes(bytes: number, locale: string): string {
    const fa = locale === "fa";
    if (bytes <= 0) return fa ? "صفر بایت" : "0 B";
    const units = BYTE_UNITS[fa ? "fa" : "en"];
    const exp = Math.min(Math.floor(Math.log10(bytes) / 3), units.length - 1);
    const value = bytes / 1000 ** exp;
    const fixed = value.toFixed(value < 10 && exp > 0 ? 1 : 0).replace(/\.0$/, "");
    if (!fa) return `${fixed} ${units[exp]}`;
    return `${localizeDigits(fixed, locale).replace(".", "٫")} ${units[exp]}`;
}

export function formatDate(iso: string | null | undefined, locale: string): string {
    if (!iso) return "—";
    const d = new Date(iso);
    return new Intl.DateTimeFormat(locale === "fa" ? "fa-IR" : "en-US", { dateStyle: "medium" }).format(d);
}

/** Minor units per major unit for the currencies the console displays (mirrors `currencies.minor_per_major`). */
const MINOR_PER_MAJOR: Record<string, number> = { IRR: 1, IRT: 10 };

/** Group digits with the locale separator: `1,500,000` (en) / `۱٬۵۰۰٬۰۰۰` (fa). */
export function formatGrouped(n: number, locale: string): string {
    const grouped = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(n);
    return locale === "fa" ? localizeDigits(grouped, locale).replace(/,/g, "٬") : grouped;
}

/**
 * Exact money for billing surfaces: stored Rial minor units → the display currency (toman by
 * default), grouped, Persian digits under `fa`, with a currency word. Fleet GMV keeps the compact
 * {@link formatMoney}; anything an operator reconciles uses this.
 */
export function formatMoneyExact(minorRial: number, locale: string, display: "IRT" | "IRR" = "IRT"): string {
    const major = Math.round(minorRial / (MINOR_PER_MAJOR[display] ?? 1));
    return `${formatGrouped(major, locale)} ${currencyWord(locale, display)}`;
}

/** Currency word for the display unit (`تومان` / `Toman`). */
export function currencyWord(locale: string, display: "IRT" | "IRR" = "IRT"): string {
    if (locale === "fa") return display === "IRT" ? "تومان" : "ریال";
    return display === "IRT" ? "Toman" : "IRR";
}

/**
 * Compact money in toman — `۴٫۸ میلیارد تومان` / `4.8B Toman`. `currency` is the stored minor-unit
 * currency (Rial by default); a currency the console can't convert keeps its own code.
 */
export function formatMoneyCompact(minor: number, locale: string, currency = "IRR"): string {
    if (minor === 0) return formatMoneyZero(locale, currency);
    if (!(currency in MINOR_PER_MAJOR)) return `${formatCompact(minor, locale)} ${currency}`;
    const rial = minor * (MINOR_PER_MAJOR[currency] ?? 1);
    return `${formatCompact(Math.round(rial / MINOR_PER_MAJOR.IRT), locale)} ${currencyWord(locale)}`;
}

/**
 * A zero amount for display surfaces (KPI tiles, compact columns, the `Money` component): `صفر تومان`
 * under `fa`, because a lone Persian zero (`۰`) is a small dot that reads as a blank or a stray mark;
 * `0 Toman` under `en`. Exact billing formatters keep the digit.
 */
export function formatMoneyZero(locale: string, currency = "IRR"): string {
    const unit = currency in MINOR_PER_MAJOR ? currencyWord(locale) : currency;
    return `${locale === "fa" ? "صفر" : "0"} ${unit}`;
}

/** Exact money in toman from any stored currency the console knows (see {@link formatMoneyCompact}). */
export function formatMoneyIn(minor: number, locale: string, currency = "IRR"): string {
    if (!(currency in MINOR_PER_MAJOR)) return `${formatGrouped(minor, locale)} ${currency}`;
    return formatMoneyExact(minor * (MINOR_PER_MAJOR[currency] ?? 1), locale);
}

/** Toman (what operators type) → stored Rial minor units. */
export function tomanToRial(toman: number): number {
    return Math.round(toman * MINOR_PER_MAJOR.IRT);
}

/** Stored Rial minor units → toman. */
export function rialToToman(rial: number): number {
    return rial / MINOR_PER_MAJOR.IRT;
}

/** "3 days ago" / "in 3 days" (Persian digits under `fa`). */
export function formatRelativeDays(iso: string | null | undefined, locale: string, now: Date = new Date()): string {
    if (!iso) return "—";
    const days = Math.round((new Date(iso).getTime() - now.getTime()) / 86_400_000);
    return new Intl.RelativeTimeFormat(locale === "fa" ? "fa-IR" : "en-US", { numeric: "auto" }).format(days, "day");
}

/**
 * A billing calendar date (`YYYY-MM-DD`, no time) → localized date (Jalali under `fa`). Formatted in
 * UTC so the browser's timezone can never shift it a day.
 */
export function formatCalendarDate(ymd: string | null | undefined, locale: string): string {
    if (!ymd) return "—";
    return new Intl.DateTimeFormat(locale === "fa" ? "fa-IR" : "en-US", { dateStyle: "medium", timeZone: "UTC" }).format(
        new Date(`${ymd.slice(0, 10)}T00:00:00Z`),
    );
}

/**
 * A chart bucket (`YYYY-MM-DD`) → a short localized tick: `Nov 5` / `۵ آبان` for day and week
 * buckets, `Nov 2026` / `آبان ۱۴۰۵` for month buckets (Jalali under `fa`). UTC, like
 * {@link formatCalendarDate}, so the browser's timezone never shifts a bucket.
 */
export function formatChartTick(ymd: string, locale: string, unit: "day" | "week" | "month" = "day"): string {
    const options: Intl.DateTimeFormatOptions =
        unit === "month" ? { year: "numeric", month: "short" } : { month: "short", day: "numeric" };
    return new Intl.DateTimeFormat(locale === "fa" ? "fa-IR" : "en-US", { ...options, timeZone: "UTC" }).format(
        new Date(`${ymd.slice(0, 10)}T00:00:00Z`),
    );
}

/** The current calendar date in Tehran (the billing timezone) as `YYYY-MM-DD`. */
export function billingTodayIso(now: Date = new Date()): string {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tehran" }).format(now);
}

/** Whole days from `from` to `to` (`YYYY-MM-DD`), positive when `to` is later. */
export function calendarDaysBetween(from: string, to: string): number {
    return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** `date + n days` for `YYYY-MM-DD` strings. */
export function addCalendarDays(ymd: string, days: number): string {
    return new Date(Date.parse(`${ymd}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/**
 * "5 minutes ago" / "3 hours ago" / "2 days ago" — the coarsest unit that keeps the number ≥ 1
 * (Persian digits under `fa`). For timestamps like "computed X ago" and "last admin activity".
 */
export function formatRelativeTime(iso: string | null | undefined, locale: string, now: Date = new Date()): string {
    if (!iso) return "—";
    const seconds = Math.round((new Date(iso).getTime() - now.getTime()) / 1000);
    const rtf = new Intl.RelativeTimeFormat(locale === "fa" ? "fa-IR" : "en-US", { numeric: "auto" });
    const abs = Math.abs(seconds);
    if (abs < 60) return rtf.format(0, "minute");
    if (abs < 3600) return rtf.format(Math.round(seconds / 60), "minute");
    if (abs < 86_400) return rtf.format(Math.round(seconds / 3600), "hour");
    return rtf.format(Math.round(seconds / 86_400), "day");
}

/** Date + time (Jalali under `fa`). */
export function formatDateTime(iso: string | null | undefined, locale: string): string {
    if (!iso) return "—";
    return new Intl.DateTimeFormat(locale === "fa" ? "fa-IR" : "en-US", { dateStyle: "medium", timeStyle: "short" }).format(
        new Date(iso),
    );
}

/** `{ from, to, total }` for a "1–20 of 140" pager label, localized (`from` is 0 on an empty list). */
export function pageRange(page: number, limit: number, total: number, locale: string) {
    const from = total === 0 ? 0 : (page - 1) * limit + 1;
    const to = Math.min(total, page * limit);
    return { from: formatNumber(from, locale), to: formatNumber(to, locale), total: formatNumber(total, locale) };
}
