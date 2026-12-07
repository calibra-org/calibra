import { answer, calls, defineTask, expect } from "../../lib/dsl.ts";

export default defineTask({
    id: "reports.items-sold-last-30",
    category: "read",
    shop: "read",
    role: "owner",
    access: "read",
    prompt: "در ۳۰ روز گذشته روی هم چند عدد کالا فروختیم؟",
    checks: [answer.includesAll(expect.sales("last_30_days", "items_sold")), calls.used("report_run"), calls.maxCount(3)],
    holdout: true,
});
