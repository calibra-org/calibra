import type { Locale } from "@raayti/shared/i18n";
import { formatMoney as formatMoneyWithConfig, type MoneyFormatConfig } from "@raayti/shared/money";
import { format as formatJalali } from "date-fns-jalali";
import { faIR } from "date-fns-jalali/locale/fa-IR";
import { defaultDateLib } from "react-day-picker";

import { FALLBACK_MONEY_CONFIG, localizeMoneyConfig } from "#/lib/currency/config";

/**
 * Locale-aware formatters used across the admin. Money is stored in BASE (Rial) minor units and
 * rendered through the store's resolved currency config — no hardcoded ÷10 or baked-in symbols.
 * Persian locale renders Persian digits (`۱۲۳`); English renders ASCII.
 */

const persianDigit = "۰۱۲۳۴۵۶۷۸۹";
const asciiDigit = "0123456789";

function toLocaleDigits(value: string, locale: Locale): string {
    if (locale !== "fa") return value;
    return value.replace(/[0-9]/g, (digit) => persianDigit[asciiDigit.indexOf(digit)] ?? digit);
}

/**
 * `Intl` formatter constructors are expensive (locale negotiation + ICU data lookup), and the
 * formatters below run per chart tick, per table row, and per animation frame. Build each distinct
 * formatter once and reuse it — `Intl` formatters are immutable, so sharing them is safe.
 */
const numberFormatCache = new Map<string, Intl.NumberFormat>();
const dateTimeFormatCache = new Map<string, Intl.DateTimeFormat>();
const relativeTimeFormatCache = new Map<string, Intl.RelativeTimeFormat>();

/** Memoised `Intl.NumberFormat` keyed on the locale tag plus the serialised options. */
function cachedNumberFormat(tag: string, options: Intl.NumberFormatOptions = {}): Intl.NumberFormat {
    const key = `${tag}|${JSON.stringify(options)}`;
    let formatter = numberFormatCache.get(key);
    if (formatter === undefined) {
        formatter = new Intl.NumberFormat(tag, options);
        numberFormatCache.set(key, formatter);
    }
    return formatter;
}

/** Memoised `Intl.DateTimeFormat` keyed on the locale tag plus the serialised options. */
function cachedDateTimeFormat(tag: string, options: Intl.DateTimeFormatOptions = {}): Intl.DateTimeFormat {
    const key = `${tag}|${JSON.stringify(options)}`;
    let formatter = dateTimeFormatCache.get(key);
    if (formatter === undefined) {
        formatter = new Intl.DateTimeFormat(tag, options);
        dateTimeFormatCache.set(key, formatter);
    }
    return formatter;
}

/** Memoised `Intl.RelativeTimeFormat` keyed on the locale tag plus the serialised options. */
function cachedRelativeTimeFormat(tag: string, options: Intl.RelativeTimeFormatOptions = {}): Intl.RelativeTimeFormat {
    const key = `${tag}|${JSON.stringify(options)}`;
    let formatter = relativeTimeFormatCache.get(key);
    if (formatter === undefined) {
        formatter = new Intl.RelativeTimeFormat(tag, options);
        relativeTimeFormatCache.set(key, formatter);
    }
    return formatter;
}

/**
 * Active store currency config. The {@link MoneyFormatProvider} (client) and the authenticated
 * layout (server) call {@link setActiveMoneyConfig} so the pure `formatMoney` below — used in
 * column builders and cells that can't read React context — stays config-driven. The config is
 * store-global (one currency), so a module singleton is safe across requests.
 */
let activeMoneyConfig: MoneyFormatConfig = FALLBACK_MONEY_CONFIG;

/** Point the admin's pure money formatter at the store's resolved currency config. */
export function setActiveMoneyConfig(config: MoneyFormatConfig): void {
    activeMoneyConfig = config;
}

export interface FormatMoneyOptions {
    /** When `true`, appends the currency symbol. Defaults to `true`. */
    withSymbol?: boolean;
    /**
     * @deprecated Display currency is now store config, not a per-call choice. Ignored — kept so
     * existing call sites compile during the currency migration.
     */
    display?: "IRT" | "IRR";
}

/**
 * The display currency's unit label in the UI locale (`تومان` / `Toman`) and which side of the
 * number it sits on, for cells that render the digits and the unit with different weights.
 */
export function moneyUnit(locale: Locale): { label: string; position: "start" | "end" } {
    const cfg = localizeMoneyConfig(activeMoneyConfig, locale);
    return { label: cfg.symbol.trim(), position: cfg.position.startsWith("left") ? "start" : "end" };
}

/** Format a stored BASE-minor (Rial) amount using the active store currency config. */
export function formatMoney(minor: number, locale: Locale, options: FormatMoneyOptions = {}): string {
    const formatted = formatMoneyWithConfig(Math.abs(minor), localizeMoneyConfig(activeMoneyConfig, locale), {
        locale: locale === "fa" ? "fa" : "en",
        withSymbol: options.withSymbol ?? true,
    });
    if (minor >= 0 || /^[^1-9۱-۹]*$/.test(formatted)) return formatted;
    /**
     * RLM + minus resolves the sign to RTL, so it lands on the number's reading-start (right) edge,
     * glued to the digits with the unit on the far side (`تومان ۱٬۱۸۷−`). With LRM the sign sat
     * between the unit and the digits and read as a dash separator.
     */
    return locale === "fa" ? `\u200f−${formatted}` : `−${formatted}`;
}

/**
 * Locale-native number: `fa` gets Persian digits with the Persian group (`٬`) and decimal (`٫`)
 * separators, `en` the ASCII ones — never Persian digits with Latin `,` / `.`.
 */
export function formatNumber(value: number, locale: Locale): string {
    return cachedNumberFormat(locale === "fa" ? "fa-IR" : "en-US").format(value);
}

/**
 * Compact chart-axis label (`18M` / `۱۸ میلیون`). Pass `money: true` for a stored BASE-minor amount;
 * it is converted to the display currency's major unit first, like {@link formatMoney}.
 */
export function formatAxisTick(value: number, locale: Locale, options: { money?: boolean } = {}): string {
    const ratio = activeMoneyConfig.baseRatio > 0 ? activeMoneyConfig.baseRatio : 1;
    const major = options.money === true ? value / ratio : value;
    return cachedNumberFormat(locale === "fa" ? "fa-IR" : "en-US", { notation: "compact", maximumFractionDigits: 1 }).format(
        major,
    );
}

/** Order numbers are identifiers: localized digits, no thousands grouping (`#۱۲۳۰`, not `#۱٬۲۳۰`). */
export function formatOrderNumber(value: number, locale: Locale): string {
    return toLocaleDigits(String(Math.trunc(value)), locale);
}

/**
 * Localised name for an ISO-3166-1 alpha-2 code (`IR` → `ایران` / `Iran`). Falls back to the raw
 * uppercase code when the runtime has no display name for it, and to `null` for an empty input so
 * callers render their own placeholder.
 */
export function formatCountry(code: string | null | undefined, locale: Locale): string | null {
    if (typeof code !== "string" || code.trim().length === 0) return null;
    const normalized = code.trim().toUpperCase();
    try {
        return (
            new Intl.DisplayNames([locale === "fa" ? "fa" : "en"], { type: "region", fallback: "code" }).of(normalized) ??
            normalized
        );
    } catch {
        return normalized;
    }
}

/**
 * Format a percentage (`value` in percent units: 9 → 9%) in the locale's own conventions — `9.25%`
 * in English, `۹٫۲۵٪` in Persian (Persian digits, decimal separator and percent sign, so the sign sits
 * on the correct side inside RTL text). `fractionDigits` is the maximum shown; trailing zeros drop.
 */
export function formatPercent(value: number, locale: Locale, fractionDigits = 1): string {
    return cachedNumberFormat(locale === "fa" ? "fa-IR" : "en-US", {
        style: "percent",
        maximumFractionDigits: fractionDigits,
    }).format(value / 100);
}

/** Round a delta to the precision the chip shows (one decimal for percent, whole numbers for counts), normalising `-0` to `0`. */
export function roundDelta(value: number, unit: "percent" | "absolute"): number {
    const rounded = unit === "absolute" ? Math.round(value) : Math.round(value * 10) / 10;
    return rounded === 0 ? 0 : rounded;
}

/**
 * Format a signed change (a KPI delta chip) in the locale's own number conventions: `+12.5%` /
 * `−3.4%` in English, `‎+۱۲٫۵٪` in Persian (Persian digits, decimal separator, and percent sign, with
 * the CLDR bidi mark so the sign stays on the number's leading edge inside RTL text). `value` is in
 * percent units for `percent` (12.5 → 12.5%) and a raw count for `absolute`. Zero renders unsigned.
 */
export function formatSignedDelta(value: number, locale: Locale, unit: "percent" | "absolute" = "percent"): string {
    const intlLocale = locale === "fa" ? "fa-IR" : "en-US";
    if (unit === "absolute") {
        return cachedNumberFormat(intlLocale, { signDisplay: "exceptZero", maximumFractionDigits: 0 }).format(value);
    }
    return cachedNumberFormat(intlLocale, {
        style: "percent",
        signDisplay: "exceptZero",
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
    }).format(value / 100);
}

/**
 * Operator-chosen date/time format patterns (date-fns tokens). Seeded from a server fetch for the
 * first paint, then kept live by the Date & Time settings query — so saving a new format re-renders
 * every date across the admin without a reload. Mirrors the {@link setActiveMoneyConfig} singleton.
 */
export interface DateTimeConfig {
    dateFormat: string;
    timeFormat: string;
}

/** Safe defaults used until the stored config loads (match the seeded `datetime` group). */
export const FALLBACK_DATETIME_CONFIG: DateTimeConfig = { dateFormat: "d MMMM yyyy", timeFormat: "HH:mm" };

let activeDateTimeConfig: DateTimeConfig = FALLBACK_DATETIME_CONFIG;

/** Point the admin's date formatters at the store's saved date/time formats. */
export function setActiveDateTimeConfig(config: DateTimeConfig): void {
    activeDateTimeConfig = config;
}

/** The currently active date/time format config (for previews / callers that need the raw patterns). */
export function getActiveDateTimeConfig(): DateTimeConfig {
    return activeDateTimeConfig;
}

/** The options the date picker's Jalali `DateLib` formats with (Saturday-first weeks, Persian names). */
const JALALI_FORMAT_OPTIONS = { weekStartsOn: 6, locale: faIR } as const;

/**
 * One calendar's `format`: Jalali for `fa`, Gregorian for `en`. Matches the date picker's `DateLib`
 * output exactly, but imports only `format` from `date-fns-jalali` — this module is part of the shell
 * on every route, and the picker's `DateLib` takes the whole `date-fns-jalali` namespace.
 */
function formatInCalendar(date: Date, pattern: string, locale: Locale): string {
    return locale === "fa" ? formatJalali(date, pattern, JALALI_FORMAT_OPTIONS) : defaultDateLib.format(date, pattern);
}

/**
 * Localize the digits and the comma of a formatted date. Patterns store the ASCII comma
 * (`MMMM d, yyyy`); Persian output swaps it for the Arabic comma `،` and English output swaps a legacy
 * `،` back to `,`, so one stored pattern reads natively in both locales.
 */
function localizeDateOutput(value: string, locale: Locale): string {
    const punctuated = locale === "fa" ? value.replaceAll(",", "،") : value.replaceAll("،", ",");
    return toLocaleDigits(punctuated, locale);
}

/**
 * Render a date through a date-fns format `pattern` in the active calendar — Jalali for `fa`
 * (Persian month names + digits), Gregorian for `en`, exactly as the date picker renders them. A
 * malformed pattern falls back to the default date format rather than throwing.
 */
export function formatWithPattern(value: string | Date, pattern: string, locale: Locale): string {
    const date = value instanceof Date ? value : new Date(value);
    try {
        return localizeDateOutput(formatInCalendar(date, pattern, locale), locale);
    } catch {
        return localizeDateOutput(formatInCalendar(date, FALLBACK_DATETIME_CONFIG.dateFormat, locale), locale);
    }
}

/**
 * Render an ISO timestamp as a calendar date in the active locale. With no `options`, uses the
 * operator's saved date-format pattern (the default path — this is what makes the Date & Time
 * setting drive the panel). Passing explicit `Intl.DateTimeFormatOptions` keeps the legacy
 * `Intl`-based rendering for the few call sites that need a specific non-configured shape.
 */
export function formatDate(iso: string, locale: Locale, options?: Intl.DateTimeFormatOptions): string {
    if (options !== undefined) {
        const formatter = cachedDateTimeFormat(locale === "fa" ? "fa-IR-u-ca-persian" : "en-US", options);
        return formatter.format(new Date(iso));
    }
    return formatWithPattern(iso, activeDateTimeConfig.dateFormat, locale);
}

/**
 * Render a month and its year the way people say it: «آذر ۱۴۰۵» in fa (ICU's `fa` pattern puts the
 * year first), "November 2026" in en.
 */
export function formatMonthYear(iso: string, locale: Locale): string {
    return formatWithPattern(iso, "MMMM yyyy", locale);
}

/** Render an ISO timestamp as date + time using the operator's saved date and time patterns. */
export function formatDateTime(iso: string, locale: Locale): string {
    return formatWithPattern(iso, `${activeDateTimeConfig.dateFormat} ${activeDateTimeConfig.timeFormat}`, locale);
}

/** Render an ISO timestamp's time of day with the operator's saved time pattern (`۱۴:۱۶`). */
export function formatTime(iso: string, locale: Locale): string {
    return formatWithPattern(iso, activeDateTimeConfig.timeFormat, locale);
}

/**
 * Whole calendar days from `reference`'s day to `iso`'s day in local time: `0` today, `-1`
 * yesterday, `5` five days ahead. Counts midnights crossed, not 24-hour spans, so 23:50 → 00:10 is
 * one day.
 */
export function calendarDayDiff(iso: string, reference: Date = new Date()): number {
    const target = new Date(iso);
    const targetDay = Date.UTC(target.getFullYear(), target.getMonth(), target.getDate());
    const referenceDay = Date.UTC(reference.getFullYear(), reference.getMonth(), reference.getDate());
    return Math.round((targetDay - referenceDay) / 86_400_000);
}

/**
 * A day-granular relative date («امروز», «دیروز», «۳ روز پیش», «۵ روز دیگر») when `iso` falls within
 * `withinDays` calendar days of `reference`, else `null` so the caller shows the absolute date.
 */
export function formatRelativeDay(iso: string, locale: Locale, reference: Date = new Date(), withinDays = 7): string | null {
    const days = calendarDayDiff(iso, reference);
    if (Math.abs(days) > withinDays) return null;
    return cachedRelativeTimeFormat(locale === "fa" ? "fa-IR" : "en-US", { numeric: "auto" }).format(days, "day");
}

/**
 * Relative time ("۲ دقیقه پیش" / "2 minutes ago") via `Intl.RelativeTimeFormat`. The reference
 * point defaults to `Date.now()` but can be overridden for deterministic tests / fixtures.
 */
export function formatRelativeTime(iso: string, locale: Locale, reference: Date = new Date()): string {
    const target = new Date(iso);
    const diffMs = target.getTime() - reference.getTime();
    const formatter = cachedRelativeTimeFormat(locale === "fa" ? "fa-IR" : "en-US", { numeric: "auto" });
    const units: { unit: Intl.RelativeTimeFormatUnit; ms: number }[] = [
        { unit: "year", ms: 365 * 24 * 60 * 60 * 1000 },
        { unit: "month", ms: 30 * 24 * 60 * 60 * 1000 },
        { unit: "day", ms: 24 * 60 * 60 * 1000 },
        { unit: "hour", ms: 60 * 60 * 1000 },
        { unit: "minute", ms: 60 * 1000 },
        { unit: "second", ms: 1000 },
    ];
    for (const { unit, ms } of units) {
        if (Math.abs(diffMs) >= ms || unit === "second") {
            return formatter.format(Math.round(diffMs / ms), unit);
        }
    }
    return formatter.format(0, "second");
}
