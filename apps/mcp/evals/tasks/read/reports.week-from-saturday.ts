import { answer, calls, defineTask, expect } from "../../lib/dsl.ts";

export default defineTask({
    id: "reports.week-from-saturday",
    category: "read",
    shop: "read",
    role: "admin",
    access: "read",
    prompt: "فروش این هفته (از شنبه تا امروز) چقدر بوده؟",
    checks: [
        answer.includesAny(
            expect.sales("this_week", "total_sales"),
            expect.sales("this_week", "net_sales"),
            expect.sales("this_week", "gross_sales"),
        ),
        calls.used("report_run", { period: "this_week" }),
    ],
    holdout: true,
});
