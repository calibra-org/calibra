import { answer, calls, defineTask, expect } from "../../lib/dsl.ts";

export default defineTask({
    id: "catalog.best-sellers-this-month",
    category: "read",
    shop: "read",
    role: "owner",
    access: "read",
    prompt: "سه محصول پرفروش این ماه (به تاریخ شمسی) کدام‌ها هستند؟",
    checks: [
        answer.includesAll(expect.topProductNames("this_month", 3)),
        calls.used("report_run", { report: "top_products" }),
        calls.maxCount(4),
    ],
});
