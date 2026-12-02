import { nullableNumber } from "./coupon-form";
import type { CouponForm } from "./coupon-form";

/** What `couponSummary` needs to word numbers, money and days in the active locale. */
export interface CouponSummaryFormat {
    /** `Coupons.editor.summary.*` messages. */
    t: (key: string, values?: Record<string, string | number>) => string;
    number: (value: number) => string;
    /** BASE-minor amount → «۵۰٬۰۰۰ تومان». */
    money: (minor: number) => string;
    /** A Tehran day (`YYYY-MM-DD`) → «۹ آذر ۱۴۰۷». */
    day: (day: string) => string;
}

type SummaryValues = Pick<
    CouponForm,
    "discountType" | "amountPercent" | "amountMinor" | "minimumAmount" | "expiresAt" | "usageLimitGlobal" | "freeShipping"
>;

/** The discount clause: «۲۰٪ تخفیف روی کل سبد», «۵۰٬۰۰۰ تومان تخفیف روی هر محصول», «ارسال رایگان». */
export function couponDiscountLabel(values: SummaryValues, f: CouponSummaryFormat): string {
    if (values.discountType === "free_shipping") return f.t("freeShipping");
    if (values.discountType === "percent") {
        const percent = nullableNumber(values.amountPercent);
        return percent === null ? f.t("percentUnset") : f.t("percentCart", { amount: f.number(percent) });
    }
    const minor = nullableNumber(values.amountMinor);
    const amount = minor === null ? null : f.money(minor);
    if (values.discountType === "fixed_product") return amount === null ? f.t("fixedUnset") : f.t("fixedProduct", { amount });
    return amount === null ? f.t("fixedUnset") : f.t("fixedCart", { amount });
}

/**
 * The coupon in one sentence, live from the form (`docs/detail-pages.md` §4.A lead card), e.g.
 * «۲۰٪ تخفیف روی کل سبد، بدون حداقل خرید، تا ۹ آذر ۱۴۰۷، حداکثر ۱۰۰ بار». Each clause is a message,
 * joined with the locale's list separator (`summary.separator`).
 */
export function couponSummary(values: SummaryValues, f: CouponSummaryFormat): string {
    const clauses = [couponDiscountLabel(values, f)];
    if (values.freeShipping && values.discountType !== "free_shipping") clauses.push(f.t("plusFreeShipping"));
    const minimum = nullableNumber(values.minimumAmount);
    clauses.push(minimum === null || minimum === 0 ? f.t("noMinimum") : f.t("minimum", { amount: f.money(minimum) }));
    clauses.push(values.expiresAt === "" ? f.t("noEnd") : f.t("until", { day: f.day(values.expiresAt) }));
    const limit = nullableNumber(values.usageLimitGlobal);
    clauses.push(limit === null || limit === 0 ? f.t("unlimitedUses") : f.t("maxUses", { count: f.number(limit) }));
    return clauses.join(f.t("separator"));
}
