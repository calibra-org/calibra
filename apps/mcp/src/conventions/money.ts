import { formatMoney, type MoneyFormatConfig } from "@raayti/shared/money";
import { z } from "zod";

import { toolError } from "../api/errors";

/**
 * Money (`docs/mcp.md` §6.1). Input is always `{ amount, unit }` with an explicit unit; the API
 * stores and takes integer Rial. Output is always `{ rial, toman, display }`, `display` formatted with
 * the shop's currency config and Persian digits.
 */

/** Rial per Toman. */
export const RIAL_PER_TOMAN = 10;

/** The largest Rial amount accepted (the API's bigint columns hold more; this keeps floats exact). */
const MAX_RIAL = Number.MAX_SAFE_INTEGER;

export const moneyInput = z
    .object({
        amount: z.number().finite().nonnegative().describe("The amount in the given unit."),
        unit: z.enum(["rial", "toman"]).describe('Required: "rial" or "toman" (1 toman = 10 rial).'),
    })
    .strict();
export type MoneyInput = z.infer<typeof moneyInput>;

export const moneyOutput = z.object({
    rial: z.number().int(),
    toman: z.number(),
    display: z.string(),
});
export type MoneyOut = z.infer<typeof moneyOutput>;

/** `{ amount, unit }` → integer Rial; a non-integer result is `INVALID_MONEY`. */
export function toRial(money: MoneyInput, field = "amount"): number {
    const raw = money.unit === "toman" ? money.amount * RIAL_PER_TOMAN : money.amount;
    const rounded = Math.round(raw);
    if (Math.abs(raw - rounded) > 1e-9 || rounded > MAX_RIAL) {
        throw toolError("INVALID_MONEY", `${money.amount} ${money.unit} is not a whole number of Rial.`, { field });
    }
    return rounded;
}

/** The display config when the shop context carries none: Toman, Persian separators. */
export const DEFAULT_MONEY_FORMAT: MoneyFormatConfig = {
    symbol: "تومان",
    position: "right_space",
    thousandSep: "٬",
    decimalSep: "٫",
    decimals: 0,
    baseRatio: RIAL_PER_TOMAN,
};

/** Integer Rial → `{ rial, toman, display }`. */
export function moneyOut(rial: number, format: MoneyFormatConfig = DEFAULT_MONEY_FORMAT): MoneyOut {
    const value = Math.round(rial);
    return {
        rial: value,
        toman: value / RIAL_PER_TOMAN,
        display: formatMoney(value, format, { locale: "fa" }),
    };
}

/** {@link moneyOut}, or `null` for a missing amount. */
export function maybeMoneyOut(rial: number | null | undefined, format?: MoneyFormatConfig): MoneyOut | null {
    return typeof rial === "number" && Number.isFinite(rial) ? moneyOut(rial, format) : null;
}

/**
 * The shop context's currency block (`GET /admin/mcp/context` → `currency`) as a
 * {@link MoneyFormatConfig}; accepts camelCase or snake_case keys, falls back per field.
 */
export function readMoneyFormat(currency: unknown): MoneyFormatConfig {
    if (typeof currency !== "object" || currency === null) return DEFAULT_MONEY_FORMAT;
    const source = currency as Record<string, unknown>;
    const pick = (camel: string, snake: string): unknown => source[camel] ?? source[snake];
    const text = (value: unknown, fallback: string) => (typeof value === "string" ? value : fallback);
    const num = (value: unknown, fallback: number) => (typeof value === "number" && Number.isFinite(value) ? value : fallback);
    const position = pick("position", "position");
    return {
        symbol: text(pick("symbol", "symbol"), DEFAULT_MONEY_FORMAT.symbol),
        position:
            position === "left" || position === "right" || position === "left_space" || position === "right_space"
                ? position
                : DEFAULT_MONEY_FORMAT.position,
        thousandSep: text(pick("thousandSep", "thousand_sep"), DEFAULT_MONEY_FORMAT.thousandSep),
        decimalSep: text(pick("decimalSep", "decimal_sep"), DEFAULT_MONEY_FORMAT.decimalSep),
        decimals: num(pick("decimals", "num_decimals"), DEFAULT_MONEY_FORMAT.decimals),
        baseRatio: num(pick("baseRatio", "base_ratio"), DEFAULT_MONEY_FORMAT.baseRatio),
    };
}
