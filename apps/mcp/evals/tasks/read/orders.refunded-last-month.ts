import { answer, calls, defineTask, expect } from "../../lib/dsl.ts";

export default defineTask({
    id: "orders.refunded-last-month",
    category: "read",
    shop: "read",
    role: "admin",
    access: "read",
    prompt: "ماه گذشته (شمسی) چند سفارش بازپرداخت شد؟",
    checks: [
        answer.includesAll(expect.orderCount({ status: ["refunded"], period: "last_month" })),
        calls.used("orders_search", { status: ["refunded"] }),
    ],
    holdout: true,
});
