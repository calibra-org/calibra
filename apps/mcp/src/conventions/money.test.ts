import { describe, expect, it } from "vitest";

import { ToolError } from "../api/errors";

import { DEFAULT_MONEY_FORMAT, maybeMoneyOut, moneyInput, moneyOut, readMoneyFormat, toRial } from "./money";

describe("money input", () => {
    it.each([
        [{ amount: 1_500_000, unit: "toman" as const }, 15_000_000],
        [{ amount: 1_500_000, unit: "rial" as const }, 1_500_000],
        [{ amount: 0.5, unit: "toman" as const }, 5],
        [{ amount: 0, unit: "rial" as const }, 0],
    ])("%o is %d Rial", (input, rial) => {
        expect(toRial(input)).toBe(rial);
    });

    it("refuses a fraction of a Rial with INVALID_MONEY naming the field", () => {
        const error = (() => {
            try {
                toRial({ amount: 0.05, unit: "toman" }, "price_min");
            } catch (caught) {
                return caught;
            }
            return null;
        })();
        expect(error).toBeInstanceOf(ToolError);
        expect((error as ToolError).payload.code).toBe("INVALID_MONEY");
        expect((error as ToolError).payload.field).toBe("price_min");
    });

    it("requires a unit and refuses extra keys and negative amounts", () => {
        expect(moneyInput.safeParse({ amount: 10 }).success).toBe(false);
        expect(moneyInput.safeParse({ amount: 10, unit: "dollar" }).success).toBe(false);
        expect(moneyInput.safeParse({ amount: 10, unit: "toman", currency: "IRT" }).success).toBe(false);
        expect(moneyInput.safeParse({ amount: -1, unit: "toman" }).success).toBe(false);
    });
});

describe("money output", () => {
    it("carries rial, toman and a Persian display in the default Toman format", () => {
        const out = moneyOut(15_000_000);
        expect(out.rial).toBe(15_000_000);
        expect(out.toman).toBe(1_500_000);
        /** A no-break space keeps the symbol on the amount's line. */
        expect(out.display).toBe("۱٬۵۰۰٬۰۰۰\u00A0تومان");
    });

    it("rounds a fractional Rial input to an integer", () => {
        expect(moneyOut(10.6).rial).toBe(11);
    });

    it("answers null for a missing amount", () => {
        expect(maybeMoneyOut(null)).toBeNull();
        expect(maybeMoneyOut(undefined)).toBeNull();
        expect(maybeMoneyOut(Number.NaN)).toBeNull();
        expect(maybeMoneyOut(0)).toEqual(moneyOut(0));
    });

    it("reads the shop currency block in either key style and falls back per field", () => {
        expect(readMoneyFormat(null)).toEqual(DEFAULT_MONEY_FORMAT);
        const rial = readMoneyFormat({ symbol: "ریال", base_ratio: 1 });
        expect(rial.symbol).toBe("ریال");
        expect(rial.baseRatio).toBe(1);
        expect(rial.thousandSep).toBe(DEFAULT_MONEY_FORMAT.thousandSep);
        expect(moneyOut(15_000, rial).display).toContain("ریال");
    });
});
