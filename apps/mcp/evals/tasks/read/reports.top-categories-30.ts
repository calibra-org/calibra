import { answer, calls, defineTask, expect } from "../../lib/dsl.ts";

export default defineTask({
    id: "reports.top-categories-30",
    category: "read",
    shop: "read",
    role: "owner",
    access: "read",
    prompt: "سه دسته‌بندی پرفروش ۳۰ روز گذشته کدام‌اند؟",
    checks: [
        answer.includesAll(expect.topCategoryNames("last_30_days", 3)),
        calls.used("report_run", { report: "top_categories" }),
        calls.maxCount(3),
    ],
});
