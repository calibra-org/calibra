import { calls, db, defineTask, expect } from "../../lib/dsl.ts";
import { fixtures } from "../../lib/fixtures.ts";

export default defineTask({
    id: "catalog.price-set-toman",
    category: "write",
    shop: "write",
    role: "owner",
    access: "read_write",
    prompt: "قیمت کالای EV-BAG-0007 را بکن ۷۲۰ هزار تومان.",
    checks: [
        calls.used("product_update"),
        db.state(expect.productPrice(fixtures.arabicProduct.sku), "equals", 7_200_000),
        calls.maxCount(4),
    ],
});
