import { DateTime } from "luxon";

import Coupon from "#models/coupon";
import CouponTranslation from "#models/coupon_translation";

/** **LOCAL DEVELOPMENT ONLY.** Four everyday coupons for a demo shop, upserted by code inside a tenant context. */
export async function seedDemoCoupons(): Promise<number> {
    const now = DateTime.utc();
    const plans = [
        { code: "WELCOME10", fa: "۱۰٪ تخفیف اولین خرید", en: "10% off the first order", percent: "10.00", perUser: 1, days: 60 },
        {
            code: "YALDA20",
            fa: "۲۰٪ تخفیف یلدا برای کالاهای بدون حراج",
            en: "Yalda: 20% off full-price items",
            percent: "20.00",
            days: 14,
        },
        {
            code: "GIFT200",
            fa: "۲۰۰ هزار تومان تخفیف خرید بالای ۲ میلیون",
            en: "200,000 toman off over 2 million",
            amount: 2_000_000,
            minimum: 20_000_000,
            days: 45,
        },
        { code: "FREESEND", fa: "ارسال رایگان", en: "Free delivery", days: 30 },
    ];
    for (const plan of plans) {
        const coupon = await Coupon.updateOrCreate(
            { code: plan.code },
            {
                code: plan.code,
                discountType: plan.percent ? "percent" : plan.amount ? "fixed_cart" : "free_shipping",
                amountMinor: plan.amount ?? null,
                amountPercent: plan.percent ?? null,
                startsAt: null,
                expiresAt: now.plus({ days: plan.days }),
                individualUse: false,
                excludeSaleItems: plan.code === "YALDA20",
                minimumAmount: plan.minimum ?? null,
                maximumAmount: null,
                usageLimitGlobal: null,
                usageLimitPerUser: plan.perUser ?? null,
                limitUsageToXItems: null,
                freeShipping: !plan.percent && !plan.amount,
                status: "active",
                attributes: {},
            },
        );
        await CouponTranslation.query().where("coupon_id", Number(coupon.id)).delete();
        for (const locale of ["fa", "en"] as const) {
            await CouponTranslation.create({ couponId: coupon.id, locale, description: plan[locale] });
        }
    }
    return plans.length;
}
