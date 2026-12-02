import { BaseTransformer } from "@adonisjs/core/transformers";

import type CouponRedemption from "#models/coupon_redemption";

/** Per-order facts the redemptions endpoint attaches as `$extras.detail` before serialising. */
export interface CouponRedemptionDetail {
    orderNumber: number | null;
    orderTotalMinor: number;
    /** This coupon's discount on the order (its `order_coupon_lines` snapshot), minor units. */
    discountMinor: number;
    customerName: string | null;
}

export default class CouponRedemptionTransformer extends BaseTransformer<CouponRedemption> {
    toObject() {
        const r = this.resource;
        const detail = (r.$extras.detail ?? null) as CouponRedemptionDetail | null;
        return {
            id: Number(r.id),
            coupon_id: Number(r.couponId),
            order_id: Number(r.orderId),
            order_number: detail?.orderNumber ?? null,
            order_total_minor: detail?.orderTotalMinor ?? null,
            discount_minor: detail?.discountMinor ?? null,
            customer_id: r.customerId === null ? null : Number(r.customerId),
            customer_name: detail?.customerName ?? null,
            email_snapshot: r.emailSnapshot,
            redeemed_at: r.redeemedAt?.toISO() ?? null,
            created_at: r.createdAt?.toISO() ?? null,
        };
    }
}
