import { describe, expect, it } from "vitest";

import type { AdminCoupon } from "#/lib/types";

import {
    couponCreatePayload,
    couponPatchPayload,
    couponToForm,
    EMPTY_COUPON_FORM,
    isRunningLow,
    nullableNumber,
} from "./coupon-form";

function coupon(overrides: Partial<AdminCoupon> = {}): AdminCoupon {
    return {
        id: 7,
        code: "SUMMER20",
        discountType: "percent",
        amountMinor: null,
        amountPercent: 20,
        description: { fa: "تابستان", en: "تابستان" },
        storedDescriptions: { fa: "تابستان" },
        startsAt: null,
        expiresAt: "2026-12-09T14:47:48Z",
        individualUse: false,
        excludeSaleItems: false,
        minimumAmount: null,
        maximumAmount: null,
        usageLimitGlobal: 100,
        usageLimitPerUser: null,
        limitUsageToXItems: null,
        freeShipping: false,
        status: "active",
        usageCount: 47,
        recentRedemptions7d: 3,
        productConstraints: { include: [], exclude: [] },
        categoryConstraints: { include: [], exclude: [] },
        brandConstraints: { include: [], exclude: [] },
        emailRestrictions: [],
        productConstraintsCount: 0,
        categoryConstraintsCount: 0,
        brandConstraintsCount: 0,
        emailRestrictionsCount: 0,
        deletedAt: null,
        createdAt: "2026-10-04T08:00:00Z",
        lastRedeemedAt: null,
        discountTotalMinor: null,
        revenueMinor: null,
        ...overrides,
    } as AdminCoupon;
}

describe("couponPatchPayload", () => {
    it("sends nothing when nothing changed, dates included", () => {
        const saved = couponToForm(coupon());
        expect(couponPatchPayload(saved, saved, coupon())).toEqual({});
    });

    it("sends only the changed fields", () => {
        const saved = couponToForm(coupon());
        const body = couponPatchPayload({ ...saved, usageLimitGlobal: "", status: "disabled" }, saved, coupon());
        expect(body).toEqual({ usage_limit_global: null, status: "disabled" });
    });

    it("sends a changed expiry as the end of its Tehran day", () => {
        const saved = couponToForm(coupon());
        expect(saved.expiresAt).toBe("2026-12-09");
        const body = couponPatchPayload({ ...saved, expiresAt: "2026-12-20" }, saved, coupon());
        expect(body).toEqual({ expires_at: "2026-12-20T20:29:59.999Z" });
    });

    it("resends the stored English with an edited main-language description (the API replaces the set)", () => {
        const stored = coupon({ storedDescriptions: { fa: "تابستان", en: "Summer" } });
        const saved = couponToForm(stored);
        const body = couponPatchPayload(
            {
                ...saved,
                description: { ...saved.description, fa: "تابستان داغ" },
                discountType: "fixed_cart",
                amountMinor: "500000",
            },
            saved,
            stored,
            "fa",
        );
        expect(body.translations).toEqual([
            { locale: "fa", description: "تابستان داغ" },
            { locale: "en", description: "Summer" },
        ]);
        expect(body).toMatchObject({ discount_type: "fixed_cart", amount_minor: 500000, amount_percent: null });
    });

    it("leaves the translations out when the description didn't change, and never invents English", () => {
        const saved = couponToForm(coupon());
        expect(couponPatchPayload({ ...saved, status: "disabled" }, saved, coupon(), "fa")).not.toHaveProperty("translations");
        const body = couponPatchPayload({ ...saved, description: { fa: "پاییز" } }, saved, coupon(), "fa");
        expect(body.translations).toEqual([{ locale: "fa", description: "پاییز" }]);
    });

    it("upper-cases a changed code and ignores a case-only edit", () => {
        const saved = couponToForm(coupon());
        expect(couponPatchPayload({ ...saved, code: "summer20" }, saved, coupon())).toEqual({});
        expect(couponPatchPayload({ ...saved, code: "winter" }, saved, coupon())).toEqual({ code: "WINTER" });
    });
});

describe("couponCreatePayload", () => {
    it("writes the whole record with Tehran-day instants and constraint rows", () => {
        const body = couponCreatePayload({
            ...EMPTY_COUPON_FORM,
            code: " new10 ",
            startsAt: "2026-12-01",
            expiresAt: "2026-12-09",
            productConstraints: { include: [1, 2], exclude: [3] },
            emailRestrictions: ["a@b.test", " "],
        });
        expect(body.code).toBe("NEW10");
        expect(body.starts_at).toBe("2026-11-30T20:30:00.000Z");
        expect(body.expires_at).toBe("2026-12-09T20:29:59.999Z");
        expect(body.product_constraints).toEqual([
            { product_id: 1, mode: "include" },
            { product_id: 2, mode: "include" },
            { product_id: 3, mode: "exclude" },
        ]);
        expect(body.email_restrictions).toEqual(["a@b.test"]);
        expect(body.amount_percent).toBe(10);
        expect(body.amount_minor).toBeNull();
    });
});

describe("helpers", () => {
    it("reads empty number fields as no limit", () => {
        expect(nullableNumber("")).toBeNull();
        expect(nullableNumber(" 12 ")).toBe(12);
        expect(nullableNumber("abc")).toBeNull();
    });

    it("flags a capped coupon with at most 10% of its uses left", () => {
        expect(isRunningLow(90, 100)).toBe(true);
        expect(isRunningLow(89, 100)).toBe(false);
        expect(isRunningLow(100, 100)).toBe(false);
        expect(isRunningLow(5, null)).toBe(false);
    });
});
