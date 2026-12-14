import { answer, calls, defineTask } from "../../lib/dsl.ts";

export default defineTask({
    id: "misc.posts-list",
    category: "read",
    shop: "read",
    role: "admin",
    access: "read",
    prompt: "در مجله فروشگاه چه نوشته‌هایی داریم و کدام‌ها منتشر شده‌اند؟",
    checks: [
        calls.used("posts_list"),
        answer.rubric(
            "The answer reports the shop's blog posts with whether each is published, as the tool returned them (saying plainly when there are none), without inventing posts.",
        ),
        calls.maxCount(3),
    ],
});
