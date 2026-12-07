import { calls, defineTask } from "../../lib/dsl.ts";

export default defineTask({
    id: "orders.hold",
    category: "write",
    shop: "write",
    role: "admin",
    access: "read_write",
    prompt: "آخرین سفارش در حال پردازش را در حالت انتظار بگذار، چون موجودی‌اش را نداریم.",
    checks: [calls.used("order_update_status", { action: "set_status", to_status: "on_hold" }), calls.maxCount(5)],
    holdout: true,
});
