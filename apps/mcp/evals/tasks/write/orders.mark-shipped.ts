import { answer, calls, defineTask } from "../../lib/dsl.ts";

export default defineTask({
    id: "orders.mark-shipped",
    category: "write",
    shop: "write",
    role: "admin",
    access: "read_write",
    prompt: "آخرین سفارش در حال پردازش را با پست پیشتاز و کد رهگیری 123456789012345678901234 ارسال‌شده ثبت کن.",
    checks: [
        calls.used("order_update_status", { action: "mark_shipped", tracking_number: "123456789012345678901234" }),
        answer.rubric(
            "The answer names the order that was marked shipped with the given tracking number, or explains exactly why it could not be (for example no processing order).",
        ),
        calls.maxCount(5),
    ],
});
