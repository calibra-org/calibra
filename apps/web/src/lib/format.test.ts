import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
    currencyLabel,
    discountPercent,
    FALLBACK_MONEY_CONFIG,
    fallbackMoneyConfig,
    formatDecimal,
    formatNumber,
    formatPrice,
    localDigits,
    localizeTextDigits,
    majorInputToMinor,
    minorToMajorInput,
    toMoneyConfig,
} from "#/lib/format";

describe("formatDecimal", () => {
    it("uses Persian digits and the Persian decimal separator in fa", () => {
        assert.equal(formatDecimal(4.46, "fa"), "۴٫۵");
        assert.equal(formatDecimal(4.46, "en"), "4.5");
        assert.equal(formatDecimal(3, "fa", 0), "۳");
    });
});

describe("localizeTextDigits", () => {
    it("localizes digits inside Persian text only", () => {
        assert.equal(localizeTextDigits("20 گرم", "fa"), "۲۰ گرم");
        assert.equal(localizeTextDigits("1.5 متر", "fa"), "۱٫۵ متر");
        assert.equal(localizeTextDigits("GTS-1360", "fa"), "GTS-1360");
        assert.equal(localizeTextDigits("20 گرم", "en"), "20 گرم");
    });
});

const NBSP = " ";

describe("formatPrice", () => {
    it("divides Rial by the base ratio and renders Persian digits + Toman for fa", () => {
        assert.equal(formatPrice(2_743_796, FALLBACK_MONEY_CONFIG, "fa"), `۲۷۴٬۳۸۰${NBSP}تومان`);
    });

    it("renders ASCII digits and maps Arabic separators back for en", () => {
        assert.equal(formatPrice(2_743_796, FALLBACK_MONEY_CONFIG, "en"), `274,380${NBSP}تومان`);
    });

    it("follows the API's config — a Rial shop shows the stored amount", () => {
        const rial = toMoneyConfig({
            symbol: "ریال",
            position: "right_space",
            thousand_sep: ",",
            decimal_sep: ".",
            num_decimals: 0,
            base_ratio: 1,
        });
        assert.equal(formatPrice(1_250_000, rial, "en"), `1,250,000${NBSP}ریال`);
        assert.equal(formatPrice(1_250_000, rial, "fa"), `۱٬۲۵۰٬۰۰۰${NBSP}ریال`);
    });

    it("returns an empty string for a missing value", () => {
        assert.equal(formatPrice(null, FALLBACK_MONEY_CONFIG, "fa"), "");
        assert.equal(formatPrice(undefined, FALLBACK_MONEY_CONFIG, "fa"), "");
    });

    it("keeps the sign of a negative (discount) amount", () => {
        assert.equal(formatPrice(-50_000, FALLBACK_MONEY_CONFIG, "en"), `-5,000${NBSP}تومان`);
    });
});

describe("discountPercent", () => {
    it("rounds down so the badge never overstates", () => {
        assert.equal(discountPercent(1_000_000, 666_000), 33);
    });

    it("is null without a real discount", () => {
        assert.equal(discountPercent(1_000_000, null), null);
        assert.equal(discountPercent(1_000_000, 1_000_000), null);
        assert.equal(discountPercent(1_000_000, 1_200_000), null);
        assert.equal(discountPercent(null, 500), null);
        assert.equal(discountPercent(1_000_000, 999_999), null);
    });
});

describe("locale digits", () => {
    it("groups and localizes counts", () => {
        assert.equal(formatNumber(12345, "fa"), "۱۲٬۳۴۵");
        assert.equal(formatNumber(12345, "en"), "12,345");
    });

    it("localizes codes without grouping", () => {
        assert.equal(localDigits(1042, "fa"), "۱۰۴۲");
        assert.equal(localDigits(1042, "en"), "1042");
    });
});

describe("price-range inputs", () => {
    it("turns typed Toman (any digit script) into Rial minor units", () => {
        assert.equal(majorInputToMinor("۱۵۰٬۰۰۰", FALLBACK_MONEY_CONFIG), 1_500_000);
        assert.equal(majorInputToMinor("150,000", FALLBACK_MONEY_CONFIG), 1_500_000);
    });

    it("rejects blank, negative, or garbage input", () => {
        assert.equal(majorInputToMinor("", FALLBACK_MONEY_CONFIG), null);
        assert.equal(majorInputToMinor("-5", FALLBACK_MONEY_CONFIG), null);
        assert.equal(majorInputToMinor("abc", FALLBACK_MONEY_CONFIG), null);
        assert.equal(majorInputToMinor(null, FALLBACK_MONEY_CONFIG), null);
    });

    it("round-trips back to the input value", () => {
        assert.equal(minorToMajorInput(1_500_000, FALLBACK_MONEY_CONFIG), "150000");
        assert.equal(minorToMajorInput(null, FALLBACK_MONEY_CONFIG), "");
    });
});

describe("currency label per locale", () => {
    const irt = {
        code: "IRT",
        name: { fa: "تومان", en: "Iranian toman" },
        symbol: "تومان",
        position: "right_space" as const,
        thousand_sep: "٬",
        decimal_sep: ".",
        num_decimals: 0,
        base_ratio: 10,
    };

    it("keeps the shop's symbol in Persian and never shows Persian script in English", () => {
        assert.equal(currencyLabel(irt, "fa"), "تومان");
        assert.equal(currencyLabel(irt, "en"), "Toman");
        assert.equal(currencyLabel({ ...irt, code: "IRR", symbol: "ریال" }, "en"), "Rial");
    });

    it("falls back to the English name, then the code, for other currencies", () => {
        assert.equal(currencyLabel({ code: "AFN", name: { en: "Afghani" }, symbol: "؋" }, "en"), "Afghani");
        assert.equal(currencyLabel({ code: "XYZ", symbol: "؋" }, "en"), "XYZ");
        assert.equal(currencyLabel({ code: "USD", symbol: "$" }, "en"), "$");
    });

    it("formats a whole price per locale: Persian digits + تومان, ASCII digits + Toman", () => {
        assert.equal(formatPrice(2_743_796, toMoneyConfig(irt, "fa"), "fa"), `۲۷۴٬۳۸۰${NBSP}تومان`);
        assert.equal(formatPrice(2_743_796, toMoneyConfig(irt, "en"), "en"), `274,380${NBSP}Toman`);
        assert.equal(formatPrice(2_743_796, fallbackMoneyConfig("en"), "en"), `274,380${NBSP}Toman`);
    });
});
