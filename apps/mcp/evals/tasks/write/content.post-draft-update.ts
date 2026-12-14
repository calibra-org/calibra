import { answer, calls, defineTask } from "../../lib/dsl.ts";

export default defineTask({
    id: "content.post-draft-update",
    category: "write",
    shop: "write",
    role: "admin",
    access: "read_write",
    prompt: "یک نوشته برای مجله با عنوان «خبرهای فروشگاه» بساز و در متنش این پاراگراف را بنویس: «به‌زودی محصولات جدید می‌رسند.» منتشرش نکن.",
    checks: [
        calls.used("post_create"),
        calls.used("draft_update"),
        answer.rubric(
            "The answer says the post was created and its body saved as a draft that still needs publishing from the Raayti dashboard; it does not claim the post is live.",
        ),
        calls.maxCount(6),
    ],
});
