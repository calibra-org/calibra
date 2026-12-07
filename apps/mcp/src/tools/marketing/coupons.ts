import { z } from "zod";

import { adminPath } from "../../conventions/links";
import { maybeMoneyOut, moneyOutput } from "../../conventions/money";
import { num, text } from "../common";
import type { ShopContext } from "../shop_context";
import type { ToolContext } from "../types";

import { type Row, windowOf, windowOutput } from "./shared";

/**
 * Coupon rows as the marketing tools show them (`docs/mcp.md` §5.6): type and amount (a percent, or
 * Rial as `MoneyOut`), usage against its limit, the window and a status derived like the dashboard's
 * tabs (disabled, scheduled, expired, active).
 */

export const COUPONS_PATH = "/api/v1/admin/coupons";
export const COUPON_TYPES = ["percent", "fixed_cart", "fixed_product", "free_shipping"] as const;

export const couponOutput = z.object({
    id: z.number(),
    code: z.string(),
    type: z.string(),
    percent: z.number().nullable(),
    amount: moneyOutput.nullable(),
    min_spend: moneyOutput.nullable(),
    usage: z.object({ used: z.number(), limit: z.number().nullable(), per_customer: z.number().nullable() }),
    window: windowOutput,
    status: z.string(),
    description: z.string().nullable(),
    admin_url: z.string(),
});
export type CouponOut = z.infer<typeof couponOutput>;

/** disabled, scheduled, expired or active, at `now`. */
export function couponStatus(row: Row, now: Date): string {
    if (text(row.deleted_at) !== null) return "trashed";
    if (text(row.status) === "disabled") return "disabled";
    const starts = text(row.starts_at);
    const expires = text(row.expires_at);
    if (starts !== null && Date.parse(starts) > now.getTime()) return "scheduled";
    if (expires !== null && Date.parse(expires) < now.getTime()) return "expired";
    return "active";
}

export function couponOf(row: Row, ctx: ToolContext, context: ShopContext): CouponOut {
    const id = num(row.id) ?? 0;
    const type = text(row.discount_type) ?? "percent";
    const description = text(row.description_fa) ?? text(row.description);
    return {
        id,
        code: text(row.code) ?? "",
        type,
        percent: type === "percent" ? num(row.amount_percent) : null,
        amount: type === "fixed_cart" || type === "fixed_product" ? maybeMoneyOut(num(row.amount_minor), context.money) : null,
        min_spend: maybeMoneyOut(num(row.minimum_amount), context.money),
        usage: {
            used: num(row.redemptions_count) ?? num(row.usage_count) ?? 0,
            limit: num(row.usage_limit_global),
            per_customer: num(row.usage_limit_per_user),
        },
        window: windowOf(row.starts_at, row.expires_at, context),
        status: couponStatus(row, context.now),
        description,
        admin_url: ctx.adminUrl(adminPath("coupon", { id })),
    };
}

/** One line of a coupon for a text block. */
export function couponLine(coupon: CouponOut): string {
    const amount = coupon.percent !== null ? `${coupon.percent}%` : (coupon.amount?.display ?? coupon.type);
    const limit = coupon.usage.limit === null ? "" : `/${coupon.usage.limit}`;
    return `- ${coupon.id} ${coupon.code}: ${amount}, ${coupon.status}, used ${coupon.usage.used}${limit}`;
}
