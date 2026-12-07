import { answer, calls, defineTask } from "../../lib/dsl.ts";

export default defineTask({
    id: "misc.coupon-percent",
    category: "read",
    shop: "read",
    role: "admin",
    access: "read",
    prompt: "کد تخفیف YALDA1405 چند درصد تخفیف می‌دهد؟",
    checks: [answer.matches(/(?<!\d)15\s*(%|٪|درصد)/), calls.anyOf("search", "coupons_search"), calls.maxCount(4)],
    holdout: true,
});
