import { answer, calls, defineTask, expect } from "../../lib/dsl.ts";
import { fixtures } from "../../lib/fixtures.ts";

export default defineTask({
    id: "customers.last-order",
    category: "read",
    shop: "read",
    role: "staff",
    access: "read",
    prompt: "آخرین سفارش نرگس رضایی (شماره ۰۹۱۲۱۲۳۴۵۶۷) چه شماره‌ای بود؟",
    checks: [
        answer.includesAll(expect.orderNumbers({ customerPhone: fixtures.customer.phone, top: 1 })),
        calls.anyOf("orders_search", "customer_get"),
        calls.maxCount(4),
    ],
});
