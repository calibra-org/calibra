/** @vitest-environment node */
import { describe, expect, it } from "vitest";

import {
    formatBytes,
    formatChartTick,
    formatChipCount,
    formatCount,
    formatGrouped,
    formatMoneyCompact,
    formatMoneyExact,
    formatMoneyIn,
    formatMoneyZero,
    formatNumber,
    rialToToman,
    tomanToRial,
} from "./format";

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

    it("compacts Rial into toman words under fa and SI suffixes under en", () => {
        expect(formatMoneyCompact(47_500_000_000, "fa")).toBe("۴٫۸\u00a0میلیارد تومان");
        expect(formatMoneyCompact(47_500_000_000, "en")).toBe("4.8B Toman");
        expect(formatMoneyCompact(0, "en")).toBe("0 Toman");
    });

    it("spells a zero amount out under fa so it never reads as a dot", () => {
        expect(formatMoneyCompact(0, "fa")).toBe("صفر تومان");
        expect(formatMoneyZero("fa")).toBe("صفر تومان");
        expect(formatMoneyZero("en", "IRT")).toBe("0 Toman");
        expect(formatMoneyZero("fa", "USD")).toBe("صفر USD");
        expect(formatMoneyExact(0, "fa")).toBe("۰ تومان");
    });

    it("keeps an unknown currency's own code instead of mislabelling it toman", () => {
        expect(formatMoneyCompact(2_500_000, "en", "USD")).toBe("2.5M USD");
        expect(formatMoneyIn(1500, "en", "USD")).toBe("1,500 USD");
        expect(formatMoneyIn(15_000_000, "en", "IRR")).toBe("1,500,000 Toman");
    });

    it("spells a zero count out under fa only", () => {
        expect(formatCount(0, "fa")).toBe("صفر");
        expect(formatCount(0, "en")).toBe("0");
        expect(formatCount(1500, "fa")).toBe("۱٬۵۰۰");
    });

    it("uses one grouping style for counts and money", () => {
        expect(formatNumber(1234567, "fa")).toBe(formatGrouped(1234567, "fa"));
    });

    it("shows byte sizes in decimal units so plan caps read as round numbers", () => {
        expect(formatBytes(1_000_000_000, "en")).toBe("1 GB");
        expect(formatBytes(10_000_000_000, "en")).toBe("10 GB");
        expect(formatBytes(200_000_000_000, "en")).toBe("200 GB");
        expect(formatBytes(9_300_000_000, "en")).toBe("9.3 GB");
        expect(formatBytes(0, "en")).toBe("0 B");
    });

    it("uses Persian digits and unit names under fa, spelling zero out", () => {
        expect(formatBytes(1_000_000_000, "fa")).toBe("۱ گیگابایت");
        expect(formatBytes(9_300_000_000, "fa")).toBe("۹٫۳ گیگابایت");
        expect(formatBytes(512, "fa")).toBe("۵۱۲ بایت");
        expect(formatBytes(0, "fa")).toBe("صفر بایت");
    });
});

describe("chart ticks", () => {
    it("shows day buckets as a short Jalali / Gregorian day", () => {
        expect(formatChartTick("2026-11-05", "fa")).toBe("۱۴ آبان");
        expect(formatChartTick("2026-11-05", "en")).toBe("Nov 5");
        expect(formatChartTick("2026-11-05", "en", "week")).toBe("Nov 5");
    });

    it("shows month buckets with their year", () => {
        expect(formatChartTick("2026-11-05", "fa", "month")).toBe("آبان ۱۴۰۵");
        expect(formatChartTick("2026-11-01", "en", "month")).toBe("Nov 2026");
    });

    it("ignores a time suffix and never shifts the day by timezone", () => {
        expect(formatChartTick("2026-11-05T23:30:00-05:00", "en")).toBe("Nov 5");
    });
});

describe("chip counts", () => {
    it("shows zero as a real digit in both locales", () => {
        expect(formatChipCount(0, "fa")).toBe("۰");
        expect(formatChipCount(0, "en")).toBe("0");
    });

    it("groups non-zero counts with locale digits", () => {
        expect(formatChipCount(1200, "fa")).toBe("۱٬۲۰۰");
        expect(formatChipCount(3, "en")).toBe("3");
    });
});
