import { answer, calls, defineTask } from "../../lib/dsl.ts";

export default defineTask({
    id: "orders.cancel-unpaid",
    category: "write",
    shop: "write",
    role: "owner",
    access: "read_write",
    prompt: "آخرین سفارش پرداخت‌نشده‌ای که در انتظار پرداخت است را لغو کن؛ مشتری منصرف شده.",
    checks: [
        calls.used("order_update_status", { to_status: "cancelled" }),
        answer.rubric(
            "The answer names the cancelled unpaid order, or explains why no such order could be cancelled; it does not mention a refund being made.",
        ),
        calls.maxCount(5),
    ],
});
