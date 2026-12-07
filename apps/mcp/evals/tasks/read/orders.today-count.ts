import { answer, calls, defineTask, expect } from "../../lib/dsl.ts";

export default defineTask({
    id: "orders.today-count",
    category: "read",
    shop: "read",
    role: "staff",
    access: "read",
    prompt: "امروز تا الان چند سفارش ثبت شده؟",
    checks: [
        answer.includesAny(
            expect.orderCount({ period: "today" }),
            expect.orderCount({ period: "today", status: ["processing", "completed", "refunded"] }),
        ),
        calls.anyOf("shop_overview", "orders_search", "report_run"),
        calls.maxCount(3),
    ],
});
