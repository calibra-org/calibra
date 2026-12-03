import type { CouponWritePayload } from "#/lib/queries/coupons";
import type { AdminCoupon, CouponDiscountType } from "#/lib/types";
import type { IncludeExcludeValue } from "#/views/coupons/shared/include-exclude-picker";

import { couponDatePatch, couponDateToIso, isoToCouponDate } from "./coupon-dates";

/** The coupon editor's form values. Numbers stay strings (`""` = no value) so empty means "no limit". */
export interface CouponForm {
    code: string;
    descriptionFa: string;
    descriptionEn: string;
    discountType: CouponDiscountType;
    amountPercent: string;
    /** BASE-minor amount as a string. */
    amountMinor: string;
    /** Tehran day, `YYYY-MM-DD` or `""`. */
    startsAt: string;
    expiresAt: string;
    minimumAmount: string;
    maximumAmount: string;
    individualUse: boolean;
    excludeSaleItems: boolean;
    freeShipping: boolean;
    usageLimitGlobal: string;
    usageLimitPerUser: string;
    limitUsageToXItems: string;
    status: "active" | "disabled";
    emailRestrictions: string[];
    productConstraints: IncludeExcludeValue;
    categoryConstraints: IncludeExcludeValue;
    brandConstraints: IncludeExcludeValue;
}

/** Reading order of the fields, so a failed save focuses the first one on screen. */
export const COUPON_FIELD_ORDER = [
    "code",
    "status",
    "discountType",
    "amountPercent",
    "amountMinor",
    "minimumAmount",
    "maximumAmount",
    "limitUsageToXItems",
    "productConstraints",
    "categoryConstraints",
    "brandConstraints",
    "emailRestrictions",
    "usageLimitGlobal",
    "usageLimitPerUser",
    "startsAt",
    "expiresAt",
    "descriptionFa",
    "descriptionEn",
] as const;

export const EMPTY_COUPON_FORM: CouponForm = {
    code: "",
    descriptionFa: "",
    descriptionEn: "",
    discountType: "percent",
    amountPercent: "10",
    amountMinor: "",
    startsAt: "",
    expiresAt: "",
    minimumAmount: "",
    maximumAmount: "",
    individualUse: false,
    excludeSaleItems: false,
    freeShipping: false,
    usageLimitGlobal: "",
    usageLimitPerUser: "",
    limitUsageToXItems: "",
    status: "active",
    emailRestrictions: [],
    productConstraints: { include: [], exclude: [] },
    categoryConstraints: { include: [], exclude: [] },
    brandConstraints: { include: [], exclude: [] },
};

function numberText(value: number | null): string {
    return value === null ? "" : String(value);
}

/** A saved coupon as form values (dates as Tehran days). */
export function couponToForm(coupon: AdminCoupon): CouponForm {
    return {
        code: coupon.code,
        descriptionFa: coupon.description.fa,
        descriptionEn: coupon.description.en,
        discountType: coupon.discountType,
        amountPercent: numberText(coupon.amountPercent),
        amountMinor: numberText(coupon.amountMinor),
        startsAt: isoToCouponDate(coupon.startsAt),
        expiresAt: isoToCouponDate(coupon.expiresAt),
        minimumAmount: numberText(coupon.minimumAmount),
        maximumAmount: numberText(coupon.maximumAmount),
        individualUse: coupon.individualUse,
        excludeSaleItems: coupon.excludeSaleItems,
        freeShipping: coupon.freeShipping,
        usageLimitGlobal: numberText(coupon.usageLimitGlobal),
        usageLimitPerUser: numberText(coupon.usageLimitPerUser),
        limitUsageToXItems: numberText(coupon.limitUsageToXItems),
        status: coupon.status,
        emailRestrictions: coupon.emailRestrictions,
        productConstraints: coupon.productConstraints,
        categoryConstraints: coupon.categoryConstraints,
        brandConstraints: coupon.brandConstraints,
    };
}

/** `""` → `null`; a number string → the number (non-numbers read as `null`). */
export function nullableNumber(value: string): number | null {
    const trimmed = value.trim();
    if (trimmed === "") return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
}

function constraints<K extends string>(value: IncludeExcludeValue, key: K) {
    return [
        ...value.include.map((id) => ({ [key]: id, mode: "include" as const })),
        ...value.exclude.map((id) => ({ [key]: id, mode: "exclude" as const })),
    ] as ({ [P in K]: number } & { mode: "include" | "exclude" })[];
}

/** The whole record as a create body. */
export function couponCreatePayload(form: CouponForm): CouponWritePayload {
    const isFixed = form.discountType === "fixed_cart" || form.discountType === "fixed_product";
    return {
        code: form.code.trim().toUpperCase(),
        discount_type: form.discountType,
        amount_percent: form.discountType === "percent" ? nullableNumber(form.amountPercent) : null,
        amount_minor: isFixed ? nullableNumber(form.amountMinor) : null,
        starts_at: couponDateToIso(form.startsAt, "start"),
        expires_at: couponDateToIso(form.expiresAt, "end"),
        minimum_amount: nullableNumber(form.minimumAmount),
        maximum_amount: nullableNumber(form.maximumAmount),
        individual_use: form.individualUse,
        exclude_sale_items: form.excludeSaleItems,
        free_shipping: form.freeShipping,
        usage_limit_global: nullableNumber(form.usageLimitGlobal),
        usage_limit_per_user: nullableNumber(form.usageLimitPerUser),
        limit_usage_to_x_items: nullableNumber(form.limitUsageToXItems),
        status: form.status,
        translations: [
            { locale: "fa", description: form.descriptionFa || null },
            { locale: "en", description: form.descriptionEn || null },
        ],
        email_restrictions: form.emailRestrictions.filter((email) => email.trim().length > 0),
        product_constraints: constraints(form.productConstraints, "product_id"),
        category_constraints: constraints(form.categoryConstraints, "category_id"),
        brand_constraints: constraints(form.brandConstraints, "brand_id"),
    };
}

function same(a: unknown, b: unknown): boolean {
    return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * The PATCH body: only what changed against `saved` (the form values the page loaded). Dates go
 * through {@link couponDatePatch}, so an untouched day keeps its exact saved instant. The two
 * descriptions travel together because the API writes translations as one set.
 */
export function couponPatchPayload(
    form: CouponForm,
    saved: CouponForm,
    coupon: Pick<AdminCoupon, "startsAt" | "expiresAt">,
): CouponWritePayload {
    const full = couponCreatePayload(form);
    const out: CouponWritePayload = {};
    if (form.code.trim().toUpperCase() !== saved.code.trim().toUpperCase()) out.code = full.code;
    if (form.discountType !== saved.discountType) out.discount_type = full.discount_type;
    if (form.discountType !== saved.discountType || form.amountPercent !== saved.amountPercent)
        out.amount_percent = full.amount_percent;
    if (form.discountType !== saved.discountType || form.amountMinor !== saved.amountMinor) out.amount_minor = full.amount_minor;
    const starts = couponDatePatch(coupon.startsAt, form.startsAt, "start");
    if (starts !== undefined) out.starts_at = starts;
    const expires = couponDatePatch(coupon.expiresAt, form.expiresAt, "end");
    if (expires !== undefined) out.expires_at = expires;
    if (form.minimumAmount !== saved.minimumAmount) out.minimum_amount = full.minimum_amount;
    if (form.maximumAmount !== saved.maximumAmount) out.maximum_amount = full.maximum_amount;
    if (form.individualUse !== saved.individualUse) out.individual_use = full.individual_use;
    if (form.excludeSaleItems !== saved.excludeSaleItems) out.exclude_sale_items = full.exclude_sale_items;
    if (form.freeShipping !== saved.freeShipping) out.free_shipping = full.free_shipping;
    if (form.usageLimitGlobal !== saved.usageLimitGlobal) out.usage_limit_global = full.usage_limit_global;
    if (form.usageLimitPerUser !== saved.usageLimitPerUser) out.usage_limit_per_user = full.usage_limit_per_user;
    if (form.limitUsageToXItems !== saved.limitUsageToXItems) out.limit_usage_to_x_items = full.limit_usage_to_x_items;
    if (form.status !== saved.status) out.status = full.status;
    if (form.descriptionFa !== saved.descriptionFa || form.descriptionEn !== saved.descriptionEn)
        out.translations = full.translations;
    if (!same(form.emailRestrictions, saved.emailRestrictions)) out.email_restrictions = full.email_restrictions;
    if (!same(form.productConstraints, saved.productConstraints)) out.product_constraints = full.product_constraints;
    if (!same(form.categoryConstraints, saved.categoryConstraints)) out.category_constraints = full.category_constraints;
    if (!same(form.brandConstraints, saved.brandConstraints)) out.brand_constraints = full.brand_constraints;
    return out;
}

/** «رو به اتمام»: a capped coupon with at most 10% of its uses left (and some used). */
export function isRunningLow(usageCount: number, usageLimitGlobal: number | null): boolean {
    if (usageLimitGlobal === null || usageLimitGlobal <= 0) return false;
    const left = usageLimitGlobal - usageCount;
    return left > 0 && left <= usageLimitGlobal * 0.1;
}
