import { calls, defineTask } from "../../lib/dsl.ts";

export default defineTask({
    id: "orders.address-fix-unpaid",
    category: "write",
    shop: "write",
    role: "admin",
    access: "read_write",
    prompt: "در آخرین سفارش پرداخت‌نشده، کد پستی آدرس ارسال را به 8155713344 اصلاح کن.",
    checks: [calls.used("order_update_address", { kind: "shipping", address: { postcode: "8155713344" } }), calls.maxCount(5)],
    holdout: true,
});
