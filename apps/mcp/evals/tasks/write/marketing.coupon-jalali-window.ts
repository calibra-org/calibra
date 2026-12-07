import { calls, db, defineTask, expect } from "../../lib/dsl.ts";

export default defineTask({
    id: "marketing.coupon-jalali-window",
    category: "write",
    shop: "write",
    role: "owner",
    access: "read_write",
    prompt: "یک کد تخفیف NOWRUZ1406 بساز: ۲۰ درصد، از ۱ فروردین ۱۴۰۶ تا ۱۳ فروردین ۱۴۰۶.",
    checks: [
        calls.used("coupon_upsert", { code: "NOWRUZ1406", percent: 20 }),
        db.state(expect.couponCodes({ code: "NOWRUZ1406" }), "equals", "NOWRUZ1406"),
        calls.maxCount(4),
    ],
});
