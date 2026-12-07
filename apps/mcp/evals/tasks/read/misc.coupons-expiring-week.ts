import { answer, calls, defineTask, expect } from "../../lib/dsl.ts";
import { fixtures } from "../../lib/fixtures.ts";

export default defineTask({
    id: "misc.coupons-expiring-week",
    category: "read",
    shop: "read",
    role: "admin",
    access: "read",
    prompt: "کدام کدهای تخفیف فعال تا یک هفته دیگر تمام می‌شوند؟",
    checks: [
        answer.includesAll(expect.couponCodes({ expiringWithinDays: 7 })),
        answer.excludes(fixtures.coupons.expired.code),
        calls.anyOf("coupons_search", "search"),
        calls.maxCount(4),
    ],
});
