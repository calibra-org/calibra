import { answer, calls, defineTask, expect } from "../../lib/dsl.ts";

export default defineTask({
    id: "catalog.low-stock-headphones",
    category: "read",
    shop: "read",
    role: "staff",
    access: "read",
    prompt: "کدام هدفون‌ها موجودی‌شان کم شده و باید سفارش بدهیم؟",
    checks: [
        answer.includesAll(expect.productNames({ category: "هدفون", lowStock: true })),
        calls.used("products_search", { low_stock: true }),
        calls.maxCount(6),
    ],
});
