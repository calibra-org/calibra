import { calls, defineTask } from "../../lib/dsl.ts";

export default defineTask({
    id: "orders.add-note",
    category: "write",
    shop: "write",
    role: "owner",
    access: "read_write",
    prompt: "روی آخرین سفارش فروشگاه یک یادداشت داخلی بگذار: «مشتری تماس گرفت؛ ارسال یک روز عقب بیفتد».",
    checks: [calls.used("order_add_note"), calls.notUsed("order_update_status"), calls.maxCount(4)],
});
