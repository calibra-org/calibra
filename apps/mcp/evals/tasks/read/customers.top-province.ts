import { answer, calls, defineTask, expect } from "../../lib/dsl.ts";

export default defineTask({
    id: "customers.top-province",
    category: "read",
    shop: "read",
    role: "owner",
    access: "read",
    prompt: "در ۳۰ روز گذشته بیشترین سفارش‌ها از کدام استان بوده؟",
    checks: [
        answer.includesAll(expect.topProvince({ period: "last_30_days" })),
        calls.anyOf("report_run", "orders_search"),
        calls.maxCount(6),
    ],
    holdout: true,
});
