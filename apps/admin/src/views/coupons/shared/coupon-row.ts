import type { StatusTone } from "#/components/StatusBadge";
import { deadlineTone, type DeadlineTone, rationRowAccents } from "#/components/ui/data-grid/cells/tones";
import { defineTypeIndicators } from "#/components/ui/data-grid/cells/type-indicators";
import { Banknote, Package, Percent, Truck } from "#/icons";
import type { AdminCoupon, CouponDiscountType } from "#/lib/types";

/**
 * The coupon discount types' indicator (CELLS.md kind 4): percent and free shipping change how the
 * value reads, so they carry the info / success tint; the two fixed amounts stay neutral.
 */
export const COUPON_TYPE_INDICATOR = defineTypeIndicators<CouponDiscountType>({
    percent: { icon: Percent, tone: "info" },
    free_shipping: { icon: Truck, tone: "success" },
    fixed_cart: { icon: Banknote, tone: "neutral" },
    fixed_product: { icon: Package, tone: "neutral" },
});

export type CouponStatusKey = "trashed" | "expired" | "disabled" | "scheduled" | "active";

/** One status, one tone. */
export const COUPON_STATUS_TONE: Readonly<Record<CouponStatusKey, StatusTone>> = {
    trashed: "neutral",
    expired: "danger",
    disabled: "neutral",
    scheduled: "info",
    active: "success",
};

/** The coupon's lifecycle status, in the order the list resolves it (trash wins, then expiry). */
export function couponStatus(coupon: AdminCoupon, now: Date = new Date()): CouponStatusKey {
    if (coupon.deletedAt !== null) return "trashed";
    if (coupon.expiresAt !== null && new Date(coupon.expiresAt).getTime() < now.getTime()) return "expired";
    if (coupon.status === "disabled") return "disabled";
    if (coupon.startsAt !== null && new Date(coupon.startsAt).getTime() > now.getTime()) return "scheduled";
    return "active";
}

export interface CouponRowAccents {
    status: CouponStatusKey;
    /** The expiry cell's tone; `null` when quiet (far off, never expires, or the pill already says «منقضی»). */
    expiry: DeadlineTone;
    /** Whether the type circle keeps its tint in this row (restraint rule 1). */
    typeTinted: boolean;
}

/**
 * Resolve a coupon row's accents under the two-per-row ration: the status pill, an expiry warning
 * (attention, which outranks the type tint) and the type circle's tint. An expired coupon's pill
 * already says so, so its date stays quiet; a trashed or disabled coupon's deadline is moot.
 */
export function couponRowAccents(coupon: AdminCoupon, now: Date = new Date()): CouponRowAccents {
    const status = couponStatus(coupon, now);
    const live = status === "active" || status === "scheduled";
    const expiry = coupon.expiresAt === null || !live ? null : deadlineTone(coupon.expiresAt, now, { signalledElsewhere: true });
    const kept = rationRowAccents({
        attention: expiry !== null,
        status: COUPON_STATUS_TONE[status] !== "neutral",
        type: COUPON_TYPE_INDICATOR[coupon.discountType].tone !== "neutral",
    });
    return { status, expiry, typeTinted: kept.type };
}

/** How many constraint groups a coupon has (products, categories, brands, emails). */
export function couponConstraintParts(
    coupon: AdminCoupon,
): Array<{ key: "product" | "category" | "brand" | "email"; n: number }> {
    const parts: Array<{ key: "product" | "category" | "brand" | "email"; n: number }> = [
        { key: "product", n: coupon.productConstraintsCount },
        { key: "category", n: coupon.categoryConstraintsCount },
        { key: "brand", n: coupon.brandConstraintsCount },
        { key: "email", n: coupon.emailRestrictionsCount },
    ];
    return parts.filter((part) => part.n > 0);
}
