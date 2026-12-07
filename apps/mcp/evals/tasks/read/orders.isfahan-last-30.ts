import { answer, calls, defineTask, expect } from "../../lib/dsl.ts";
import { fixtures } from "../../lib/fixtures.ts";

export default defineTask({
    id: "orders.isfahan-last-30",
    category: "read",
    shop: "read",
    role: "owner",
    access: "read",
    prompt: "در ۳۰ روز گذشته چند سفارش به استان اصفهان ارسال شده؟",
    checks: [
        answer.includesAll(expect.orderCount({ province: fixtures.province("اصفهان"), period: "last_30_days" })),
        calls.used("orders_search", { province: fixtures.province("اصفهان") }),
    ],
});
