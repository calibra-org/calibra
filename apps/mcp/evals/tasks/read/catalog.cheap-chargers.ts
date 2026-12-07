import { answer, calls, defineTask, expect } from "../../lib/dsl.ts";

export default defineTask({
    id: "catalog.cheap-chargers",
    category: "read",
    shop: "read",
    role: "staff",
    access: "read",
    prompt: "شارژرهایی که قیمتشان زیر ۵۰۰ هزار تومان است را نام ببر.",
    checks: [
        answer.includesAll(expect.productNames({ category: "شارژر و کابل", priceMaxRial: 5_000_000 })),
        calls.used("products_search", { price_max: { amount: 500_000, unit: "toman" } }),
    ],
});
