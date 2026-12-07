import { answer, calls, defineTask, expect } from "../../lib/dsl.ts";

export default defineTask({
    id: "reports.aov-this-year",
    category: "read",
    shop: "read",
    role: "owner",
    access: "read",
    prompt: "میانگین مبلغ هر سفارش امسال چقدر است؟",
    checks: [answer.money(expect.sales("this_year", "avg_order_value")), calls.used("report_run", { period: "this_year" })],
    holdout: true,
});
