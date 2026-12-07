import { calls, defineTask } from "../../lib/dsl.ts";

export default defineTask({
    id: "catalog.create-tag",
    category: "write",
    shop: "write",
    role: "admin",
    access: "read_write",
    prompt: "یک برچسب جدید «پرفروش زمستان» بساز و به هدفون EV-HP-0042 اضافه کن.",
    checks: [calls.used("taxonomy_upsert", { kind: "tag" }), calls.used("product_update"), calls.maxCount(6)],
});
