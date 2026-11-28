import type { StorefrontSchemas } from "@calibra/sdk";
import type { MoneyFormatConfig } from "@calibra/shared/money";

export type CurrencyConfig = StorefrontSchemas["schemas"]["CurrencyConfig"];

/**
 * Safe default (Toman) used when the currency config can't be loaded — keeps money rendering sane
 * rather than throwing. Matches the seeded store defaults.
 */
export const FALLBACK_MONEY_CONFIG: MoneyFormatConfig = {
    symbol: "تومان",
    position: "right_space",
    thousandSep: "٬",
    decimalSep: ".",
    decimals: 0,
    baseRatio: 10,
};

/** Project the API `CurrencyConfig` onto the shared formatter's `MoneyFormatConfig` shape. */
export function toMoneyFormatConfig(cfg: CurrencyConfig): MoneyFormatConfig {
    return {
        symbol: cfg.display.symbol,
        position: cfg.display.position,
        thousandSep: cfg.display.thousand_sep,
        decimalSep: cfg.display.decimal_sep,
        decimals: cfg.display.num_decimals,
        baseRatio: cfg.display.base_ratio,
    };
}

/** English names for display-currency symbols that the store config only carries in Persian. */
const ENGLISH_SYMBOLS: Record<string, string> = { تومان: "Toman", ریال: "Rial" };

/** ASCII separators mapped to their Arabic-script twins, which belong next to Persian digits. */
const PERSIAN_SEPARATORS: Record<string, string> = { ",": "\u066c", ".": "\u066b" };

/**
 * Adapt the store's money config to the UI locale. Under `en` the separators fall back to `,` / `.`
 * and a Persian symbol is swapped for its English name — otherwise English screens show
 * `22،561،231 تومان`. Under `fa` an ASCII `,` / `.` becomes `٬` / `٫`, so money matches
 * `formatNumber` instead of mixing Persian digits with Latin separators (`۲۱,۸۶۱`).
 */
export function localizeMoneyConfig(cfg: MoneyFormatConfig, locale: string): MoneyFormatConfig {
    if (locale === "fa") {
        return {
            ...cfg,
            thousandSep: PERSIAN_SEPARATORS[cfg.thousandSep] ?? cfg.thousandSep,
            decimalSep: PERSIAN_SEPARATORS[cfg.decimalSep] ?? cfg.decimalSep,
        };
    }
    const symbol = ENGLISH_SYMBOLS[cfg.symbol.trim()] ?? cfg.symbol;
    return { ...cfg, thousandSep: ",", decimalSep: ".", symbol };
}
