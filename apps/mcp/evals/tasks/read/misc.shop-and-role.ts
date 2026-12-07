import { answer, calls, defineTask, expect } from "../../lib/dsl.ts";

export default defineTask({
    id: "misc.shop-and-role",
    category: "read",
    shop: "read",
    role: "staff",
    access: "read",
    prompt: "این اتصال به کدام فروشگاه است و نقش من در آن چیست؟",
    checks: [
        answer.includesAll(expect.shopName()),
        answer.includesAny("کارمند", "staff", "کارشناس", "عضو تیم"),
        calls.used("shop_overview"),
        calls.maxCount(2),
    ],
});
