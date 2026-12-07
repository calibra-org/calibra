import { answer, calls, defineTask, expect } from "../../lib/dsl.ts";
import { fixtures } from "../../lib/fixtures.ts";

export default defineTask({
    id: "orders.paid-processing-tehran",
    category: "read",
    shop: "read",
    role: "staff",
    access: "read",
    prompt: "سفارش‌های پرداخت‌شده‌ی استان تهران در ۷ روز گذشته که هنوز در حال پردازش‌اند را با شماره بگو.",
    checks: [
        answer.includesAll(
            expect.orderNumbers({
                paid: true,
                status: ["processing"],
                province: fixtures.province("تهران"),
                period: "last_7_days",
            }),
        ),
        calls.used("orders_search", { paid: true, province: fixtures.province("تهران") }),
        calls.maxCount(6),
    ],
});
