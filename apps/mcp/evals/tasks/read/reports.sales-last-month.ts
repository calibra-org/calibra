import { answer, calls, defineTask, expect } from "../../lib/dsl.ts";

export default defineTask({
    id: "reports.sales-last-month",
    category: "read",
    shop: "read",
    role: "owner",
    access: "read",
    prompt: "فروش کل ماه گذشته (شمسی) چقدر بود؟",
    checks: [
        answer.includesAny(
            expect.sales("last_month", "total_sales"),
            expect.sales("last_month", "net_sales"),
            expect.sales("last_month", "gross_sales"),
        ),
        calls.used("report_run", { period: "last_month" }),
        calls.maxCount(3),
    ],
});
