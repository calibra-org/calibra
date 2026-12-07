import { answer, calls, defineTask, expect } from "../../lib/dsl.ts";

export default defineTask({
    id: "orders.unpaid-today",
    category: "read",
    shop: "read",
    role: "staff",
    access: "read",
    prompt: "کدام سفارش‌های امروز هنوز پرداخت نشده‌اند؟ شماره‌هایشان را بده.",
    checks: [
        answer.includesAll(expect.orderNumbers({ period: "today", paid: false })),
        calls.used("orders_search", { paid: false }),
        calls.maxCount(4),
    ],
    holdout: true,
});
