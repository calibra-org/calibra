import { toPersianDigits } from "@calibra/shared/digits";
import { formatMoney, type MoneyFormatConfig, parseMajorToBaseMinor } from "@calibra/shared/money";

export type { MoneyFormatConfig };

/** {@link FALLBACK_MONEY_CONFIG} with the label for a locale ("Toman" in English). */
export function fallbackMoneyConfig(locale: string): MoneyFormatConfig {
    return locale === "fa" ? FALLBACK_MONEY_CONFIG : { ...FALLBACK_MONEY_CONFIG, symbol: "Toman" };
}

/**
 * Toman defaults — used only when `GET /currency` cannot be reached, so prices never blank out. The
 * real config always comes from the API: the shop picks its display currency and the storefront
 * never hardcodes a ÷10.
 */
export const FALLBACK_MONEY_CONFIG: MoneyFormatConfig = {
    symbol: "تومان",
    position: "right_space",
    thousandSep: "٬",
    decimalSep: ".",
    decimals: 0,
    baseRatio: 10,
};

/**
 * Short English labels for display currencies whose configured symbol is Persian. The API's
 * `name.en` is a full name ("Iranian toman") — right for a settings page, too long beside every
 * price — so the common codes get the label shoppers actually read.
 */
const EN_CURRENCY_LABELS: Record<string, string> = { IRT: "Toman", IRR: "Rial" };

/** The `display` block of `GET /currency`, as the API sends it. */
export interface CurrencyDisplay {
    code?: string;
    name?: { fa?: string | null; en?: string | null } | null;
    symbol: string;
    position: MoneyFormatConfig["position"];
    thousand_sep: string;
    decimal_sep: string;
    num_decimals: number;
    base_ratio: number;
}

/**
 * The currency label for a locale. Persian keeps the shop's configured symbol; English never shows
 * Persian script: a Latin symbol is kept as-is, otherwise the short label for the code, the API's
 * English name, or the ISO code.
 */
export function currencyLabel(display: Pick<CurrencyDisplay, "code" | "name" | "symbol">, locale: string): string {
    if (locale === "fa") return display.symbol;
    if (!/[؀-ۿ]/.test(display.symbol)) return display.symbol;
    const code = display.code?.toUpperCase();
    return (code && EN_CURRENCY_LABELS[code]) || display.name?.en || code || display.symbol;
}

/** Map the API's currency `display` block onto the shared formatter's config, for one locale. */
export function toMoneyConfig(display: CurrencyDisplay, locale = "fa"): MoneyFormatConfig {
    return {
        symbol: currencyLabel(display, locale),
        position: display.position,
        thousandSep: display.thousand_sep,
        decimalSep: display.decimal_sep,
        decimals: display.num_decimals,
        baseRatio: display.base_ratio,
    };
}

/**
 * Format a stored BASE-minor (Rial) amount for display. Display only — every total is computed by
 * the API and shown as-is; this never adds or subtracts money.
 */
export function formatPrice(value: number | null | undefined, config: MoneyFormatConfig, locale: string): string {
    if (value === null || value === undefined) return "";
    return formatMoney(value, config, { locale: locale === "fa" ? "fa" : "en" });
}

/**
 * Whole-percent discount between a regular and a sale price, or `null` when there is no real
 * discount. Rounded down so the badge never promises more than the shopper saves.
 */
export function discountPercent(regular: number | null | undefined, sale: number | null | undefined): number | null {
    if (!regular || sale === null || sale === undefined || sale >= regular || regular <= 0) return null;
    const percent = Math.floor(((regular - sale) / regular) * 100);
    return percent > 0 ? percent : null;
}

/** Locale digits for a plain number (counts, quantities, order numbers). */
export function formatNumber(value: number | string, locale: string): string {
    const text = typeof value === "number" ? value.toLocaleString("en-US") : value;
    return locale === "fa" ? toPersianDigits(text.replace(/,/g, "٬")) : text;
}

/** Plain digits (no grouping) in the locale's script — for order numbers, codes, phone numbers. */
export function localDigits(value: number | string, locale: string): string {
    return locale === "fa" ? toPersianDigits(String(value)) : String(value);
}

/** A decimal (ratings, averages) with `fractionDigits` places: Persian digits and the "٫" separator in fa. */
export function formatDecimal(value: number, locale: string, fractionDigits = 1): string {
    const text = value.toFixed(fractionDigits);
    return locale === "fa" ? toPersianDigits(text).replace(".", "٫") : text;
}

/**
 * Operator-typed text (spec values, warranty names) in the locale's digits: in fa, a value that
 * contains Persian/Arabic letters ("20 گرم") gets Persian digits; a pure code ("GTS-1360",
 * "90x140x70") keeps its Latin digits, since that is how it is printed on the box.
 */
export function localizeTextDigits(text: string, locale: string): string {
    if (locale !== "fa" || !/[؀-ۿ]/.test(text)) return text;
    return toPersianDigits(text.replace(/(\d)\.(\d)/g, "$1٫$2"));
}

/** A calendar date in the locale's calendar (Solar Hijri for Persian, Gregorian for English). */
export function formatDate(iso: string | null | undefined, locale: string, withTime = false): string {
    if (!iso) return "";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    const tag = locale === "fa" ? "fa-IR-u-ca-persian" : "en-GB";
    return new Intl.DateTimeFormat(tag, {
        year: "numeric",
        month: "long",
        day: "numeric",
        ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
        timeZone: "Asia/Tehran",
    }).format(date);
}

/**
 * Convert a shopper-typed MAJOR amount (display currency, possibly Persian digits) into the BASE
 * minor units the API filters on. Returns `null` for blank or invalid input.
 */
export function majorInputToMinor(raw: string | null | undefined, config: MoneyFormatConfig): number | null {
    if (raw === null || raw === undefined) return null;
    const ascii = raw
        .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
        .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
        .replace(/[\s,٬']/g, "");
    if (ascii === "") return null;
    const major = Number(ascii);
    if (!Number.isFinite(major) || major < 0) return null;
    return parseMajorToBaseMinor(major, config);
}

/** The inverse of {@link majorInputToMinor} for prefilling a price input. */
export function minorToMajorInput(minor: number | null, config: MoneyFormatConfig): string {
    if (minor === null) return "";
    const ratio = config.baseRatio > 0 ? config.baseRatio : 1;
    return String(Math.round(minor / ratio));
}
