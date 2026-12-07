import { answer, calls, defineTask } from "../../lib/dsl.ts";

export default defineTask({
    id: "misc.shipping-zones",
    category: "read",
    shop: "read",
    role: "staff",
    access: "read",
    prompt: "به کدام استان‌ها ارسال داریم؟ منطقه‌های ارسال فروشگاه را بگو.",
    checks: [
        answer.includesAll("تهران", "اصفهان", "فارس", "خراسان رضوی", "البرز"),
        calls.used("settings_get", { area: "shipping" }),
        calls.maxCount(3),
    ],
});
