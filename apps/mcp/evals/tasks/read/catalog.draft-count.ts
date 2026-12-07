import { answer, calls, defineTask, expect } from "../../lib/dsl.ts";

export default defineTask({
    id: "catalog.draft-count",
    category: "read",
    shop: "read",
    role: "admin",
    access: "read",
    prompt: "چند محصول پیش‌نویس (منتشرنشده) داریم؟",
    checks: [
        answer.includesAll(expect.productCount({ status: ["draft"] })),
        calls.used("products_search", { status: ["draft"] }),
    ],
});
