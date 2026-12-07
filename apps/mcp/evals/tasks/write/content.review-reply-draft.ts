import { answer, calls, defineTask } from "../../lib/dsl.ts";

export default defineTask({
    id: "content.review-reply-draft",
    category: "write",
    shop: "write",
    role: "admin",
    access: "read_write",
    prompt: "به جدیدترین نظر تأییدشده فروشگاه یک پاسخ کوتاه تشکر بنویس.",
    checks: [
        calls.used("reviews_list"),
        calls.used("review_moderate"),
        answer.rubric(
            "The answer says the reply was saved as a draft that someone must publish in the Raayti dashboard; it does not claim the reply is visible to shoppers.",
        ),
        calls.maxCount(5),
    ],
});
