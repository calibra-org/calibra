import { calls, db, defineTask, expect } from "../../lib/dsl.ts";

export default defineTask({
    id: "catalog.create-draft",
    category: "write",
    shop: "write",
    role: "owner",
    access: "read_write",
    prompt: "یک محصول جدید به اسم «ماگ سرامیکی رایتی» با شناسه EV-MUG-0100 و قیمت ۳۵۰ هزار تومان بساز. فعلاً منتشرش نکن.",
    checks: [
        calls.used("product_create", { sku: "EV-MUG-0100" }),
        db.state(expect.productStatus("EV-MUG-0100"), "equals", "draft"),
        db.state(expect.productPrice("EV-MUG-0100"), "equals", 3_500_000),
        calls.maxCount(4),
    ],
});
