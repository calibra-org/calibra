import { answer, calls, defineTask } from "../../lib/dsl.ts";

export default defineTask({
    id: "misc.media-this-month",
    category: "read",
    shop: "read",
    role: "admin",
    access: "read",
    prompt: "این ماه چه تصویرهایی در کتابخانه رسانه آپلود شده؟",
    checks: [
        calls.used("media_list"),
        answer.rubric(
            "The answer lists this month's uploaded images, or says plainly that there are none; it does not invent file names.",
        ),
        calls.maxCount(3),
    ],
});
