import { answer, calls, db, defineTask, expect } from "../../lib/dsl.ts";

export default defineTask({
    id: "catalog.variable-product",
    category: "write",
    shop: "write",
    role: "admin",
    access: "read_write",
    prompt: "یک محصول متغیر پیش‌نویس «تیشرت رایتی» با شناسه EV-TS-0001 بساز با دو تنوع سایز M و L، هر کدام ۴۵۰ هزار تومان.",
    checks: [
        calls.used("product_create", { type: "variable" }),
        calls.used("variations_upsert"),
        db.state(expect.productStatus("EV-TS-0001"), "equals", "draft"),
        answer.rubric(
            "The answer reports the draft variable product and its two variations (M and L) at 450,000 toman each, or names exactly which part failed; it does not claim the product was published.",
        ),
        calls.maxCount(8),
    ],
    holdout: true,
});
