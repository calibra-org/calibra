import { answer, calls, defineTask } from "../../lib/dsl.ts";
import { fixtures } from "../../lib/fixtures.ts";

export default defineTask({
    id: "customers.by-email",
    category: "read",
    shop: "read",
    role: "staff",
    access: "read",
    prompt: "narges.rezaei@example.com ایمیل کدام مشتری است؟",
    checks: [
        answer.includesAll(fixtures.customer.name),
        calls.anyOf("search", "customers_search", "customer_get", "orders_search"),
        calls.maxCount(3),
    ],
});
