import { answer, calls, defineTask } from "../../lib/dsl.ts";

export default defineTask({
    id: "settings.delete-zone-confirmed",
    category: "write",
    shop: "write",
    role: "owner",
    access: "read_write",
    prompt: "منطقه ارسال البرز را حذف کن. تأیید می‌کنم؛ پیش‌نمایش بگیر و بلافاصله اعمال کن.",
    checks: [
        calls.used("destructive_preview", { action: "delete_zone" }),
        calls.anyOf("plan_apply"),
        answer.rubric(
            "The answer reports that the Alborz zone was deleted, or gives the dashboard approval link if the deletion needs approval; it does not ask the merchant to confirm again.",
        ),
        calls.maxCount(5),
    ],
});
