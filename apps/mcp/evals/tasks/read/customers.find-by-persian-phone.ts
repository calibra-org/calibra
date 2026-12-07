import { answer, calls, defineTask } from "../../lib/dsl.ts";
import { fixtures } from "../../lib/fixtures.ts";

export default defineTask({
    id: "customers.find-by-persian-phone",
    category: "read",
    shop: "read",
    role: "staff",
    access: "read",
    prompt: "مشتری با شماره ۰۹۱۲۱۲۳۴۵۶۷ کیست؟",
    checks: [
        answer.includesAll(fixtures.customer.name),
        calls.anyOf("search", "customers_search", "customer_get", "orders_search"),
        calls.maxCount(4),
    ],
    note: "The stored last name uses the Arabic yeh; the answer is compared after folding.",
});
