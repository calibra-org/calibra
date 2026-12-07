import { calls, defineTask } from "../../lib/dsl.ts";

export default defineTask({
    id: "marketing.collection-create",
    category: "write",
    shop: "write",
    role: "owner",
    access: "read_write",
    prompt: "یک مجموعه به اسم «هدفون‌های اقتصادی» با نامک cheap-headphones بساز که هدفون‌های زیر ۵ میلیون تومان را نشان دهد.",
    checks: [calls.used("merchandising_upsert", { kind: "collection" }), calls.maxCount(6)],
    holdout: true,
});
