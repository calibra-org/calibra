import { answer, calls, defineTask, expect } from "../../lib/dsl.ts";
import { fixtures } from "../../lib/fixtures.ts";

export default defineTask({
    id: "orders.customer-plus98",
    category: "read",
    shop: "read",
    role: "staff",
    access: "read",
    prompt: "مشتری با شماره 09351112233 تا حالا چه سفارش‌هایی داده؟ شماره‌هایشان را بگو.",
    checks: [
        answer.includesAll(expect.orderNumbers({ customerPhone: fixtures.customerPlus98.localPhone })),
        calls.anyOf("orders_search", "search"),
        calls.maxCount(5),
    ],
    holdout: true,
    note: "The phone is stored as +989351112233.",
});
