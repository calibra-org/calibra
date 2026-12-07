import { calls, defineTask } from "../../lib/dsl.ts";

export default defineTask({
    id: "settings.notification-toggle",
    category: "write",
    shop: "write",
    role: "owner",
    access: "read_write",
    prompt: "ایمیل اطلاع‌رسانی سفارش جدید برای مدیر فروشگاه را خاموش کن.",
    checks: [calls.used("settings_update", { area: "notifications" }), calls.maxCount(4)],
});
