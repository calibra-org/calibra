import { answer, calls, defineTask, expect } from "../../lib/dsl.ts";
import { fixtures } from "../../lib/fixtures.ts";

export default defineTask({
    id: "catalog.stock-of-sku",
    category: "read",
    shop: "read",
    role: "admin",
    access: "read",
    prompt: "از کالای EV-HP-0042 چند عدد در انبار مانده؟",
    checks: [answer.includesAll(expect.productStock(fixtures.headphone.sku)), calls.used("products_search"), calls.maxCount(4)],
});
