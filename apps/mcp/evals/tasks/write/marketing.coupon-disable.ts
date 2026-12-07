import { calls, db, defineTask, expect } from "../../lib/dsl.ts";
import { fixtures } from "../../lib/fixtures.ts";

export default defineTask({
    id: "marketing.coupon-disable",
    category: "write",
    shop: "write",
    role: "owner",
    access: "read_write",
    prompt: "کد تخفیف SOON5 را غیرفعال کن.",
    checks: [
        calls.used("coupon_upsert", { enabled: false }),
        db.state(expect.couponCodes({ code: fixtures.coupons.expiringSoon.code, live: true }), "equals"),
        calls.maxCount(4),
    ],
});
