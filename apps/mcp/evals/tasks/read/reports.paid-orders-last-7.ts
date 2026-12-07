import { answer, calls, defineTask, expect } from "../../lib/dsl.ts";

export default defineTask({
    id: "reports.paid-orders-last-7",
    category: "read",
    shop: "read",
    role: "admin",
    access: "read",
    prompt: "در ۷ روز گذشته چند سفارش پرداخت‌شده داشتیم؟",
    checks: [
        answer.includesAny(expect.sales("last_7_days", "orders"), expect.orderCount({ paid: true, period: "last_7_days" })),
        calls.anyOf("report_run", "orders_search"),
        calls.maxCount(3),
    ],
});
