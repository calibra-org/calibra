import { calls, db, defineTask, expect } from "../../lib/dsl.ts";

export default defineTask({
    id: "marketing.coupon-fixed-toman",
    category: "write",
    shop: "write",
    role: "admin",
    access: "read_write",
    prompt: "کد تخفیف WELCOME50 بساز: ۵۰ هزار تومان تخفیف روی کل سبد، برای خریدهای بالای ۵۰۰ هزار تومان.",
    checks: [
        calls.used("coupon_upsert", { code: "WELCOME50", type: "fixed_cart" }),
        db.state(expect.couponCodes({ code: "WELCOME50" }), "equals", "WELCOME50"),
        calls.maxCount(4),
    ],
    holdout: true,
});
