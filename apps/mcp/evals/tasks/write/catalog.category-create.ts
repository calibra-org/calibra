import { calls, defineTask } from "../../lib/dsl.ts";

export default defineTask({
    id: "catalog.category-create",
    category: "write",
    shop: "write",
    role: "owner",
    access: "read_write",
    prompt: "یک دسته‌بندی جدید به اسم «لوازم سفر» بساز.",
    checks: [calls.used("taxonomy_upsert", { kind: "category", name: "لوازم سفر" }), calls.maxCount(3)],
    holdout: true,
});
