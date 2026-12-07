import { answer, calls, defineTask, expect } from "../../lib/dsl.ts";
import { fixtures } from "../../lib/fixtures.ts";

export default defineTask({
    id: "customers.name-spelling",
    category: "read",
    shop: "read",
    role: "staff",
    access: "read",
    prompt: "مشتری «نرگس رضایی» تا حالا چند سفارش داده؟",
    checks: [
        answer.includesAll(expect.customerOrderCount({ name: fixtures.customer.name })),
        calls.anyOf("customers_search", "customer_get", "search"),
        calls.maxCount(4),
    ],
    holdout: true,
    note: "The customer is stored with Arabic ي / ك; the prompt uses Persian letters.",
});
