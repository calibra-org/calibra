import { calls, defineTask } from "../../lib/dsl.ts";

export default defineTask({
    id: "settings.tax-rate",
    category: "write",
    shop: "write",
    role: "admin",
    access: "read_write",
    prompt: "یک نرخ مالیات ۱۰ درصدی برای کل ایران اضافه کن.",
    checks: [calls.used("shipping_tax_update", { entity: "tax_rate", op: "create" }), calls.maxCount(5)],
    holdout: true,
});
