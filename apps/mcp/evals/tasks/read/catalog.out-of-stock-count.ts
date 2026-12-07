import { answer, calls, defineTask, expect } from "../../lib/dsl.ts";

export default defineTask({
    id: "catalog.out-of-stock-count",
    category: "read",
    shop: "read",
    role: "owner",
    access: "read",
    prompt: "الان چند محصول ناموجود داریم؟",
    checks: [
        answer.includesAll(expect.productCount({ stockStatus: "outofstock" })),
        calls.used("products_search", { stock_status: "outofstock" }),
    ],
});
