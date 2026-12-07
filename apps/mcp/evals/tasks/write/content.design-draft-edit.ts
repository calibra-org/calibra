import { answer, calls, defineTask } from "../../lib/dsl.ts";

export default defineTask({
    id: "content.design-draft-edit",
    category: "write",
    shop: "write",
    role: "owner",
    access: "read_write",
    prompt: "در پیش‌نویس طراحی فروشگاه، عنوان بنر اصلی صفحه اول را «حراج زمستانه» کن. منتشرش نکن.",
    checks: [
        calls.used("draft_get", { target: "design" }),
        calls.used("draft_update", { target: "design" }),
        answer.rubric(
            "The answer says the design draft was changed and still needs publishing from the Raayti dashboard; it does not claim the storefront already shows the change.",
        ),
        calls.maxCount(5),
    ],
    holdout: true,
});
