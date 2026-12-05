import { describe, expect, it } from "vitest";

import { formatMobileForField, normalizeIranianMobile, readMaskedPhone } from "./phone";

describe("normalizeIranianMobile", () => {
    it.each([
        ["۰۹۱۲۱۲۳۴۵۶۷", "09121234567"],
        ["0912 123 4567", "09121234567"],
        ["+989121234567", "09121234567"],
        ["00989121234567", "09121234567"],
        ["989121234567", "09121234567"],
        ["9121234567", "09121234567"],
        ["٠٩١٢-١٢٣-٤٥٦٧", "09121234567"],
        ["(0912) 123 4567", "09121234567"],
    ])("reads %s as %s", (input, expected) => {
        expect(normalizeIranianMobile(input)).toBe(expected);
    });

    it.each(["", "02112345678", "+14155550123", "0912123456", "091212345678", "0912abc4567", "۰۹۱۲۱۲۳۴۵۶"])(
        "rejects %s",
        (input) => {
            expect(normalizeIranianMobile(input)).toBeNull();
        },
    );

    it("rejects a missing value", () => {
        expect(normalizeIranianMobile(undefined)).toBeNull();
        expect(normalizeIranianMobile(null)).toBeNull();
    });
});

describe("formatMobileForField", () => {
    it("groups the number like the placeholder, in Persian digits", () => {
        expect(formatMobileForField("09121234567")).toBe("۰۹۱۲ ۱۲۳ ۴۵۶۷");
    });
});

describe("readMaskedPhone", () => {
    it("accepts the API's receipt and shows it in Persian digits", () => {
        expect(readMaskedPhone("0912****567")).toBe("۰۹۱۲****۵۶۷");
    });

    it.each(["", "hello", "<script>", "09121234567", "0912****56", "1912****567", "0912****567x"])("refuses %s", (value) => {
        expect(readMaskedPhone(value)).toBeNull();
    });
});
