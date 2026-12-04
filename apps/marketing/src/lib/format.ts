import { formatMoney, type MoneyFormatConfig } from "@raayti/shared/money";

/**
 * Money on the landing. Every amount in the mocks is a stored BASE-minor (Rial) value, as in the
 * product, rendered in Toman through the shared `formatMoney` with a literal config (the landing has
 * no store to read one from). The config equals the admin's Persian-localised fallback
 * (`apps/admin/src/lib/currency/config.ts`): Persian `٬` / `٫` separators, the unit after the number
 * behind a no-break space. Numbers, percentages and order numbers come straight from
 * `@raayti/shared/format`.
 */
export const TOMAN: MoneyFormatConfig = {
    symbol: "تومان",
    position: "right_space",
    thousandSep: "٬",
    decimalSep: "٫",
    decimals: 0,
    baseRatio: 10,
};

/**
 * `18_400_000` Rial → `۱٬۸۴۰٬۰۰۰ تومان`. A negative amount (a refund) carries U+2212 after an RLM,
 * the admin's rule (`apps/admin/src/lib/format.ts` `formatMoney`): the RLM resolves the sign to
 * right-to-left, so it lands on the number's reading-start edge, glued to the digits, with the unit
 * on the far side, instead of floating between the unit and the digits like a dash.
 */
export function formatToman(baseMinor: number, options: { withSymbol?: boolean } = {}): string {
    const formatted = formatMoney(Math.abs(baseMinor), TOMAN, { locale: "fa", withSymbol: options.withSymbol ?? true });
    if (baseMinor >= 0 || /^[^1-9۱-۹]*$/.test(formatted)) return formatted;
    return `‏−${formatted}`;
}
