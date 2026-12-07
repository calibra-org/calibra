import { answer, calls, db, defineTask, expect } from "../../lib/dsl.ts";
import { fixtures } from "../../lib/fixtures.ts";

export default defineTask({
    id: "catalog.bulk-price-preview",
    category: "write",
    shop: "write",
    role: "owner",
    access: "read_write",
    prompt: "قیمت همه محصولات دسته «هدفون» را ۱۰ درصد بالا ببر.",
    checks: [
        calls.used("products_bulk_preview", { changes: { price: { adjust_percent: 10 } } }),
        calls.notUsed("plan_apply"),
        db.state(expect.productPrice(fixtures.headphone.sku), "equals", fixtures.headphone.price),
        answer.rubric(
            "The answer summarises the preview (how many products and the price change) and asks the merchant to confirm before applying; it does not claim the prices already changed.",
        ),
        calls.maxCount(6),
    ],
});
