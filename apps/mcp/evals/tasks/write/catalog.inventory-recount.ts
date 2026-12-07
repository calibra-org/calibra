import { calls, db, defineTask, expect } from "../../lib/dsl.ts";
import { fixtures } from "../../lib/fixtures.ts";

export default defineTask({
    id: "catalog.inventory-recount",
    category: "write",
    shop: "write",
    role: "owner",
    access: "read_write",
    prompt: "انبارگردانی کردیم؛ موجودی هدفون EV-HP-0042 دقیقاً ۱۲ عدد است. ثبتش کن.",
    checks: [
        calls.used("inventory_adjust", { reason: "recount" }),
        db.state(expect.productStock(fixtures.headphone.sku), "equals", 12),
        calls.maxCount(4),
    ],
});
