import { answer, calls, defineTask, expect } from "../../lib/dsl.ts";
import { fixtures } from "../../lib/fixtures.ts";

export default defineTask({
    id: "orders.customer-persian-digits",
    category: "read",
    shop: "read",
    role: "staff",
    access: "read",
    prompt: "سفارش‌های مشتری با شماره ۰۹۱۲۱۲۳۴۵۶۷ را با شماره سفارش بگو.",
    checks: [
        answer.includesAll(expect.orderNumbers({ customerPhone: fixtures.customer.phone })),
        calls.used("orders_search"),
        calls.maxCount(4),
    ],
});
