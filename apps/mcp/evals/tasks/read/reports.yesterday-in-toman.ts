import { answer, calls, defineTask, expect } from "../../lib/dsl.ts";

export default defineTask({
    id: "reports.yesterday-in-toman",
    category: "read",
    shop: "read",
    role: "owner",
    access: "read",
    prompt: "فروش دیروز چند تومان شد؟",
    checks: [
        answer.includesAny(
            expect.sales("yesterday", "total_sales"),
            expect.sales("yesterday", "net_sales"),
            expect.sales("yesterday", "gross_sales"),
        ),
        answer.matches(/تومان/),
        calls.used("report_run", { period: "yesterday" }),
    ],
});
