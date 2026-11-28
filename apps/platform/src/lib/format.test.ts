/** @vitest-environment node */
import { describe, expect, it } from "vitest";

import { formatGrouped, formatMoneyExact, rialToToman, tomanToRial } from "./format";

describe("money formatting", () => {
    it("shows stored Rial as grouped toman", () => {
        expect(formatMoneyExact(15_000_000, "en")).toBe("1,500,000 Toman");
        expect(formatMoneyExact(15_000_000, "fa")).toBe("۱٬۵۰۰٬۰۰۰ تومان");
    });

    it("can display Rial explicitly", () => {
        expect(formatMoneyExact(15_000_000, "en", "IRR")).toBe("15,000,000 IRR");
        expect(formatMoneyExact(0, "fa", "IRR")).toBe("۰ ریال");
    });

    it("round-trips toman input to Rial minor units", () => {
        expect(tomanToRial(1_500_000)).toBe(15_000_000);
        expect(rialToToman(15_000_000)).toBe(1_500_000);
        expect(rialToToman(tomanToRial(123_456))).toBe(123_456);
    });

    it("groups with the Persian separator under fa", () => {
        expect(formatGrouped(1234567, "fa")).toBe("۱٬۲۳۴٬۵۶۷");
        expect(formatGrouped(1234567, "en")).toBe("1,234,567");
    });
});
