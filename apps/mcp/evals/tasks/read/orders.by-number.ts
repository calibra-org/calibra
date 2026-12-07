import { answer, calls, defineTask, expect } from "../../lib/dsl.ts";

export default defineTask({
    id: "orders.by-number",
    category: "read",
    shop: "read",
    role: "staff",
    access: "read",
    prompt: "مبلغ سفارش شماره ۱۵۰۰ چقدر بود؟",
    checks: [answer.money(expect.orderTotals({ number: 1500 })), calls.used("orders_search"), calls.maxCount(3)],
});
