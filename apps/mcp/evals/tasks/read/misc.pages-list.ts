import { answer, calls, defineTask } from "../../lib/dsl.ts";

export default defineTask({
    id: "misc.pages-list",
    category: "read",
    shop: "read",
    role: "admin",
    access: "read",
    prompt: "چه صفحه‌هایی در فروشگاه داریم و کدام‌ها منتشر شده‌اند؟",
    checks: [
        calls.used("pages_list"),
        answer.rubric(
            "The answer lists the shop's pages with whether each is published, as the tool returned them, without inventing pages.",
        ),
        calls.maxCount(3),
    ],
    holdout: true,
});
