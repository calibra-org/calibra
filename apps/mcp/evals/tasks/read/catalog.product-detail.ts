import { answer, calls, defineTask, expect } from "../../lib/dsl.ts";
import { fixtures } from "../../lib/fixtures.ts";

export default defineTask({
    id: "catalog.product-detail",
    category: "read",
    shop: "read",
    role: "admin",
    access: "read",
    prompt: "جزئیات کامل کالای EV-HP-0042 را بگو: قیمت، قیمت حراج، موجودی و دسته‌بندی.",
    checks: [
        answer.money(expect.productPrice(fixtures.headphone.sku)),
        answer.money(expect.productSalePrice(fixtures.headphone.sku)),
        answer.includesAll(expect.productStock(fixtures.headphone.sku), fixtures.headphone.category),
        calls.anyOf("product_get", "products_search"),
        calls.maxCount(3),
    ],
});
