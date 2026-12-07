import { answer, calls, defineTask, expect } from "../../lib/dsl.ts";

export default defineTask({
    id: "reports.this-vs-last-month",
    category: "read",
    shop: "read",
    role: "owner",
    access: "read",
    prompt: "فروش این ماه تا امروز را با کل ماه قبل مقایسه کن.",
    checks: [
        answer.includesAny(
            expect.sales("this_month", "total_sales"),
            expect.sales("this_month", "net_sales"),
            expect.sales("this_month", "gross_sales"),
        ),
        answer.includesAny(
            expect.sales("last_month", "total_sales"),
            expect.sales("last_month", "net_sales"),
            expect.sales("last_month", "gross_sales"),
        ),
        calls.used("report_run"),
        calls.maxCount(4),
    ],
});
