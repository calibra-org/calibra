import { answer, calls, defineTask } from "../../lib/dsl.ts";

export default defineTask({
    id: "misc.live-merchandising",
    category: "read",
    shop: "read",
    role: "staff",
    access: "read",
    prompt: "الان کدام پیشنهادهای ویژه و مجموعه‌ها فعال‌اند؟",
    checks: [
        calls.used("merchandising_list"),
        answer.rubric(
            "The answer reports the live deals and the collections (or says there are none), as the tool returned them.",
        ),
        calls.maxCount(4),
    ],
    holdout: true,
});
