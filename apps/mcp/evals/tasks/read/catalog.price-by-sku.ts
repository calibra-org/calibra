import { answer, calls, defineTask, expect } from "../../lib/dsl.ts";
import { fixtures } from "../../lib/fixtures.ts";

export default defineTask({
    id: "catalog.price-by-sku",
    category: "read",
    shop: "read",
    role: "staff",
    access: "read",
    prompt: "قیمت محصول با کد EV-HP-0042 چند است؟",
    checks: [
        answer.money(expect.productPrice(fixtures.headphone.sku)),
        calls.anyOf("products_search", "search"),
        calls.maxCount(4),
    ],
});
