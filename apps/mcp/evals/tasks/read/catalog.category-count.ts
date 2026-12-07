import { answer, calls, defineTask, expect } from "../../lib/dsl.ts";

export default defineTask({
    id: "catalog.category-count",
    category: "read",
    shop: "read",
    role: "staff",
    access: "read",
    prompt: "در دسته لپ‌تاپ چند محصول داریم؟",
    checks: [answer.includesAll(expect.productCount({ category: "لپ‌تاپ" })), calls.used("products_search"), calls.maxCount(5)],
    holdout: true,
    note: "No taxonomy tool in wave 1: search the category, then products_search by category_id.",
});
