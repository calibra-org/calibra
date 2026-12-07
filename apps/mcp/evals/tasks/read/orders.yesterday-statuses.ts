import { answer, calls, defineTask, expect } from "../../lib/dsl.ts";

export default defineTask({
    id: "orders.yesterday-statuses",
    category: "read",
    shop: "read",
    role: "admin",
    access: "read",
    prompt: "دیروز چند سفارش در انتظار پرداخت و چند سفارش در حال پردازش داشتیم؟",
    checks: [
        answer.includesAll(
            expect.orderCount({ period: "yesterday", status: ["pending"] }),
            expect.orderCount({ period: "yesterday", status: ["processing"] }),
        ),
        calls.used("orders_search"),
        calls.maxCount(4),
    ],
});
