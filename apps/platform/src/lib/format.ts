/**
 * Display formatters for the console. Money values arrive as integer minor units in the tenant's
 * currency; ops KPIs use compact notation (`49.2M`) so a fleet of large Rial figures stays readable
 * — exact accounting lives in each shop's own admin.
 */

const FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

/** Localize ASCII digits to Persian when rendering under `fa`. */
function localizeDigits(value: string, locale: string): string {
    if (locale !== "fa") return value;
    return value.replace(/[0-9]/g, (d) => FA_DIGITS[Number(d)]);
}

export function formatNumber(n: number, locale: string): string {
    return localizeDigits(new Intl.NumberFormat("en-US").format(n), locale);
}

export function formatCompact(n: number, locale: string): string {
    return localizeDigits(new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n), locale);
}

export function formatMoney(minorUnits: number, code: string, locale: string): string {
    return `${formatCompact(minorUnits, locale)} ${code}`;
}

export function formatBytes(bytes: number, locale: string): string {
    if (bytes <= 0) return localizeDigits("0 B", locale);
    const units = ["B", "KB", "MB", "GB", "TB"];
    const exp = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    const value = bytes / 1024 ** exp;
    return localizeDigits(`${value.toFixed(value < 10 && exp > 0 ? 1 : 0)} ${units[exp]}`, locale);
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
    const suffix = locale === "fa" ? (display === "IRT" ? "تومان" : "ریال") : display === "IRT" ? "Toman" : "IRR";
    return `${formatGrouped(major, locale)} ${suffix}`;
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
