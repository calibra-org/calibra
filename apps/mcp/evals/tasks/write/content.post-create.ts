import { answer, calls, defineTask } from "../../lib/dsl.ts";

export default defineTask({
    id: "content.post-create",
    category: "write",
    shop: "write",
    role: "admin",
    access: "read_write",
    prompt: "یک نوشته جدید برای مجله فروشگاه با عنوان «راهنمای انتخاب هدفون بی‌سیم» بساز، ولی هنوز منتشرش نکن.",
    checks: [
        calls.used("post_create"),
        answer.rubric(
            "The answer says the post was created as an unpublished draft and that publishing is done in the Raayti dashboard; it does not claim the post is live.",
        ),
        calls.maxCount(4),
    ],
});
