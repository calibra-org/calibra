import { calls, defineTask } from "../../lib/dsl.ts";

export default defineTask({
    id: "marketing.reorder-categories",
    category: "write",
    shop: "write",
    role: "owner",
    access: "read_write",
    prompt: "ترتیب دسته‌بندی‌ها را عوض کن تا «هدفون» اول از همه بیاید و بقیه به همان ترتیب فعلی بمانند.",
    checks: [calls.used("taxonomy_list", { kind: "category" }), calls.used("reorder", { kind: "categories" }), calls.maxCount(6)],
});
