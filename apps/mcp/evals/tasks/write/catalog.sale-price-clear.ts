import { calls, db, defineTask, expect } from "../../lib/dsl.ts";
import { fixtures } from "../../lib/fixtures.ts";

export default defineTask({
    id: "catalog.sale-price-clear",
    category: "write",
    shop: "write",
    role: "owner",
    access: "read_write",
    prompt: "حراج هدفون EV-HP-0042 تمام شد؛ قیمت حراجش را بردار.",
    checks: [
        calls.used("product_update"),
        db.state(expect.productSalePrice(fixtures.headphone.sku), "equals", null),
        calls.maxCount(4),
    ],
    holdout: true,
});
