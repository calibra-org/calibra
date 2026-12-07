import { calls, defineTask } from "../../lib/dsl.ts";

export default defineTask({
    id: "catalog.inventory-received",
    category: "write",
    shop: "write",
    role: "admin",
    access: "read_write",
    prompt: "۵ عدد کیف EV-BAG-0007 تازه از انبار رسید؛ به موجودی‌اش اضافه کن.",
    checks: [calls.used("inventory_adjust", { reason: "received", items: [{ adjust_by: 5 }] }), calls.maxCount(4)],
    holdout: true,
});
