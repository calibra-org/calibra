import { calls, db, defineTask, expect } from "../../lib/dsl.ts";
import { fixtures } from "../../lib/fixtures.ts";

export default defineTask({
    id: "catalog.sale-price-set",
    category: "write",
    shop: "write",
    role: "admin",
    access: "read_write",
    prompt: "برای هدفون EV-HP-0042 قیمت حراج ۴ میلیون و ۱۰۰ هزار تومان بگذار.",
    checks: [
        calls.used("product_update"),
        db.state(expect.productSalePrice(fixtures.headphone.sku), "equals", 41_000_000),
        db.state(expect.productPrice(fixtures.headphone.sku), "equals", fixtures.headphone.price),
        calls.maxCount(4),
    ],
});
