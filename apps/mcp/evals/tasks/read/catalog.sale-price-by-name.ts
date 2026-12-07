import { answer, calls, defineTask, expect } from "../../lib/dsl.ts";
import { fixtures } from "../../lib/fixtures.ts";

export default defineTask({
    id: "catalog.sale-price-by-name",
    category: "read",
    shop: "read",
    role: "staff",
    access: "read",
    prompt: "هدفون بی‌سیم نوا مدل X1 الان با تخفیف چند تومان فروخته می‌شود؟",
    checks: [
        answer.money(expect.productSalePrice(fixtures.headphone.sku)),
        answer.matches(/تومان/),
        calls.used("products_search"),
    ],
    holdout: true,
});
