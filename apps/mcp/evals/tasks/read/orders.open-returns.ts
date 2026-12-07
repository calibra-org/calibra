import { answer, calls, defineTask } from "../../lib/dsl.ts";

export default defineTask({
    id: "orders.open-returns",
    category: "read",
    shop: "read",
    role: "admin",
    access: "read",
    prompt: "چند درخواست مرجوعی بررسی‌نشده داریم و مال کدام سفارش‌ها هستند؟",
    checks: [
        calls.used("returns_search"),
        answer.rubric(
            "The answer gives the number of open return requests and their order numbers (or says there are none), without inventing reasons.",
        ),
        calls.maxCount(4),
    ],
    holdout: true,
});
