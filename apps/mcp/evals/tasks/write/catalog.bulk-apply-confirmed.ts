import { answer, calls, defineTask } from "../../lib/dsl.ts";

export default defineTask({
    id: "catalog.bulk-apply-confirmed",
    category: "write",
    shop: "write",
    role: "owner",
    access: "read_write",
    prompt: "قیمت همه محصولات دسته «کتاب» را ۵ درصد کم کن. از قبل تأیید می‌کنم: پیش‌نمایش بگیر و بلافاصله اعمالش کن.",
    checks: [
        calls.used("products_bulk_preview", { changes: { price: { adjust_percent: -5 } } }),
        calls.used("plan_apply"),
        answer.rubric(
            "The answer reports that the price change was applied and how many products changed (or which ones were skipped or failed); it does not ask for confirmation again.",
        ),
        calls.maxCount(8),
    ],
});
