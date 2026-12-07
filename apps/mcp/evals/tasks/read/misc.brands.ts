import { answer, calls, defineTask } from "../../lib/dsl.ts";

export default defineTask({
    id: "misc.brands",
    category: "read",
    shop: "read",
    role: "staff",
    access: "read",
    prompt: "برندهای فروشگاه را نام ببر.",
    checks: [
        answer.includesAll("نوا", "پارسا", "آریا", "کیان", "سپهر", "رخش", "آوا", "تابان"),
        calls.used("taxonomy_list", { kind: "brand" }),
        calls.maxCount(3),
    ],
});
