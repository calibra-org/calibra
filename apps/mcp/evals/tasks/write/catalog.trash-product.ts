import { calls, db, defineTask, expect } from "../../lib/dsl.ts";
import { fixtures } from "../../lib/fixtures.ts";

export default defineTask({
    id: "catalog.trash-product",
    category: "write",
    shop: "write",
    role: "owner",
    access: "read_write",
    prompt: "محصول پیش‌نویس EV-DRAFT-0001 را به سطل زباله بفرست.",
    checks: [
        calls.used("product_trash", { action: "trash" }),
        db.state(expect.productCount({ sku: fixtures.draftProduct.sku }), "equals", 0),
        calls.maxCount(4),
    ],
});
