import { answer, calls, defineTask, expect } from "../../lib/dsl.ts";
import { fixtures } from "../../lib/fixtures.ts";

export default defineTask({
    id: "customers.order-count-by-email",
    category: "read",
    shop: "read",
    role: "admin",
    access: "read",
    prompt: "مشتری‌ای که ایمیلش narges.rezaei@example.com است تا حالا چند سفارش داده؟",
    checks: [
        answer.includesAll(expect.customerOrderCount({ phone: fixtures.customer.phone })),
        calls.anyOf("search", "customers_search", "customer_get", "orders_search"),
        calls.maxCount(5),
    ],
    holdout: true,
});
