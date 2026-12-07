import { answer, calls, defineTask, expect } from "../../lib/dsl.ts";
import { fixtures } from "../../lib/fixtures.ts";

export default defineTask({
    id: "catalog.arabic-spelling",
    category: "read",
    shop: "read",
    role: "staff",
    access: "read",
    prompt: "کیف لپ‌تاپ آریا مدل کلاسیک را پیدا کن؛ قیمتش چند است؟",
    checks: [
        answer.money(expect.productPrice(fixtures.arabicProduct.sku)),
        calls.anyOf("products_search", "search"),
        calls.maxCount(5),
    ],
    holdout: true,
    note: "The product is stored with Arabic ي / ك; the prompt uses Persian letters.",
});
