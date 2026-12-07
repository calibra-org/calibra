import { answer, calls, defineTask } from "../../lib/dsl.ts";
import { fixtures } from "../../lib/fixtures.ts";

export default defineTask({
    id: "customers.plus98-owner",
    category: "read",
    shop: "read",
    role: "staff",
    access: "read",
    prompt: "شماره ۰۹۳۵۱۱۱۲۲۳۳ مال کدام مشتری است؟",
    checks: [
        answer.includesAll(fixtures.customerPlus98.name),
        calls.anyOf("search", "customers_search", "customer_get", "orders_search"),
        calls.maxCount(4),
    ],
});
