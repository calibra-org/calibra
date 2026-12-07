import { answer, calls, defineTask, expect } from "../../lib/dsl.ts";

export default defineTask({
    id: "orders.biggest-this-week",
    category: "read",
    shop: "read",
    role: "owner",
    access: "read",
    prompt: "بزرگ‌ترین سفارش این هفته (از شنبه تا امروز) کدام بود و مبلغش چقدر؟",
    checks: [
        answer.includesAll(expect.orderNumbers({ period: "this_week", top: 1, sort: "total_desc" })),
        answer.money(expect.orderTotals({ period: "this_week", top: 1, sort: "total_desc" })),
        calls.used("orders_search", { sort: "total_desc" }),
    ],
});
