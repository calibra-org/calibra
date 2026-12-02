import { describe, expect, it } from "vitest";

import fa from "../../../../messages/fa.json";

import { EMPTY_COUPON_FORM } from "./coupon-form";
import { couponSummary, type CouponSummaryFormat } from "./coupon-summary";

const messages = fa.Coupons.editor.summary as Record<string, string>;

/** A tiny ICU-free formatter over the real fa messages: `{name}` placeholders only. */
const format: CouponSummaryFormat = {
    t: (key, values = {}) =>
        (messages[key] ?? `MISSING:${key}`).replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? "")),
    number: (value) => value.toLocaleString("fa-IR"),
    money: (minor) => `${(minor / 10).toLocaleString("fa-IR")} تومان`,
    day: (day) => (day === "2028-11-29" ? "۹ آذر ۱۴۰۷" : day),
};

describe("couponSummary", () => {
    it("reads a percent coupon as one Persian sentence", () => {
        const text = couponSummary(
            { ...EMPTY_COUPON_FORM, amountPercent: "20", expiresAt: "2028-11-29", usageLimitGlobal: "100" },
            format,
        );
        expect(text).toBe("۲۰٪ تخفیف روی کل سبد، بدون حداقل خرید، تا ۹ آذر ۱۴۰۷، حداکثر ۱۰۰ بار");
    });

    it("words fixed and free-shipping coupons, a minimum and no limits", () => {
        expect(
            couponSummary(
                {
                    ...EMPTY_COUPON_FORM,
                    discountType: "fixed_product",
                    amountMinor: "500000",
                    minimumAmount: "1000000",
                    freeShipping: true,
                },
                format,
            ),
        ).toBe(
            "۵۰٬۰۰۰ تومان تخفیف روی هر محصول، همراه با ارسال رایگان، حداقل خرید ۱۰۰٬۰۰۰ تومان، بدون تاریخ پایان، بدون محدودیت تعداد",
        );
        expect(couponSummary({ ...EMPTY_COUPON_FORM, discountType: "free_shipping", freeShipping: true }, format)).toBe(
            "ارسال رایگان، بدون حداقل خرید، بدون تاریخ پایان، بدون محدودیت تعداد",
        );
    });

    it("never leaves a raw key or a placeholder behind", () => {
        const text = couponSummary(
            { ...EMPTY_COUPON_FORM, amountPercent: "", discountType: "fixed_cart", amountMinor: "" },
            format,
        );
        expect(text).not.toMatch(/MISSING|\{/);
    });
});
