import type { Locale } from "./i18n";

/**
 * Pure, locale-native number formatters shared by the admin and the marketing site (README decision
 * C26). Persian renders Persian digits with the Persian group (`٬`) and decimal (`٫`) separators;
 * English renders ASCII. Money is not here: it goes through `@raayti/shared/money` with a store's
 * `MoneyFormatConfig` (the admin's `formatMoney` reads its active store config and stays in the admin).
 */

const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

function toLocaleDigits(value: string, locale: Locale): string {
    if (locale !== "fa") return value;
    return value.replace(/[0-9]/g, (digit) => PERSIAN_DIGITS[Number(digit)] ?? digit);
}

/**
 * `Intl` formatter constructors are expensive (locale negotiation + ICU data lookup), and these
 * formatters run per chart tick, per table row and per animation frame. Each distinct formatter is
 * built once and reused; `Intl` formatters are immutable, so sharing them is safe.
 */
const numberFormatCache = new Map<string, Intl.NumberFormat>();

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

/**
 * Locale-native number: `fa` gets Persian digits with the Persian group (`٬`) and decimal (`٫`)
 * separators, `en` the ASCII ones — never Persian digits with Latin `,` / `.`.
 */
export function formatNumber(value: number, locale: Locale): string {
    return cachedNumberFormat(locale === "fa" ? "fa-IR" : "en-US").format(value);
}

/** Order numbers are identifiers: localized digits, no thousands grouping (`#۱۲۳۰`, not `#۱٬۲۳۰`). */
export function formatOrderNumber(value: number, locale: Locale): string {
    return toLocaleDigits(String(Math.trunc(value)), locale);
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
