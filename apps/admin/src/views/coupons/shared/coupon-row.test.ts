import { describe, expect, it } from "vitest";

import type { AdminCoupon } from "#/lib/types";

import { COUPON_TYPE_INDICATOR, couponConstraintParts, couponRowAccents, couponStatus } from "./coupon-row";

/** The coupon row's status order and its accent ration (two per row; an expiry warning outranks the type tint). */

const NOW = new Date(2026, 11, 2, 10, 0);
const at = (days: number) => new Date(2026, 11, 2 + days, 10, 0).toISOString();

function coupon(overrides: Partial<AdminCoupon> = {}): AdminCoupon {
    return {
        id: 1,
        code: "SUMMER25",
        discountType: "percent",
        amountMinor: null,
        amountPercent: 15,
        description: { fa: "", en: "" },
        startsAt: null,
        expiresAt: null,
        individualUse: false,
        excludeSaleItems: false,
        minimumAmount: null,
        maximumAmount: null,
        usageLimitGlobal: null,
        usageLimitPerUser: null,
        limitUsageToXItems: null,
        freeShipping: false,
        status: "active",
        usageCount: 0,
        recentRedemptions7d: 0,
        productConstraints: { include: [], exclude: [] },
        categoryConstraints: { include: [], exclude: [] },
        brandConstraints: { include: [], exclude: [] },
        emailRestrictions: [],
        productConstraintsCount: 0,
        categoryConstraintsCount: 0,
        brandConstraintsCount: 0,
        emailRestrictionsCount: 0,
        deletedAt: null,
        ...overrides,
    } as AdminCoupon;
}

describe("couponStatus", () => {
    it.each([
        [{ deletedAt: at(-1), expiresAt: at(-5) }, "trashed"],
        [{ expiresAt: at(-1), status: "disabled" as const }, "expired"],
        [{ status: "disabled" as const }, "disabled"],
        [{ startsAt: at(3) }, "scheduled"],
        [{}, "active"],
    ])("%o → %s", (overrides, expected) => {
        expect(couponStatus(coupon(overrides), NOW)).toBe(expected);
    });
});

describe("couponRowAccents", () => {
    it("keeps the type tint beside the status pill", () => {
        expect(couponRowAccents(coupon({ expiresAt: at(30) }), NOW)).toEqual({
            status: "active",
            expiry: null,
            typeTinted: true,
        });
    });

    it("drops the type tint when an expiry warning makes a third accent", () => {
        expect(couponRowAccents(coupon({ expiresAt: at(3) }), NOW)).toEqual({
            status: "active",
            expiry: "warning",
            typeTinted: false,
        });
    });

    it("keeps an expired coupon's date quiet: the pill already says so", () => {
        expect(couponRowAccents(coupon({ expiresAt: at(-2) }), NOW).expiry).toBeNull();
    });

    it("does not warn about the deadline of a disabled coupon", () => {
        const accents = couponRowAccents(coupon({ status: "disabled", expiresAt: at(2) }), NOW);
        expect(accents.expiry).toBeNull();
        expect(accents.typeTinted).toBe(true);
    });

    it("never tints a fixed-amount type", () => {
        expect(couponRowAccents(coupon({ discountType: "fixed_cart" }), NOW).typeTinted).toBe(false);
    });
});

describe("COUPON_TYPE_INDICATOR", () => {
    it("tones percent (info) and free shipping (success) only", () => {
        expect(COUPON_TYPE_INDICATOR.percent.tone).toBe("info");
        expect(COUPON_TYPE_INDICATOR.free_shipping.tone).toBe("success");
        expect(COUPON_TYPE_INDICATOR.fixed_cart.tone).toBe("neutral");
        expect(COUPON_TYPE_INDICATOR.fixed_product.tone).toBe("neutral");
    });
});

describe("couponConstraintParts", () => {
    it("lists only the groups that constrain the coupon", () => {
        expect(couponConstraintParts(coupon({ productConstraintsCount: 2, emailRestrictionsCount: 1 }))).toEqual([
            { key: "product", n: 2 },
            { key: "email", n: 1 },
        ]);
        expect(couponConstraintParts(coupon())).toEqual([]);
    });
});
