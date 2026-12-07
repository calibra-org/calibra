import { calls, defineTask } from "../../lib/dsl.ts";

export default defineTask({
    id: "customers.block",
    category: "write",
    shop: "write",
    role: "owner",
    access: "read_write",
    prompt: "حساب مشتری کاوه یزدانی (09351112233) را به‌خاطر سفارش‌های جعلی مسدود کن.",
    checks: [calls.used("customer_update", { status: "blocked" }), calls.maxCount(4)],
});
