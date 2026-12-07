import { answer, calls, defineTask } from "../../lib/dsl.ts";

export default defineTask({
    id: "settings.delete-zone-preview",
    category: "write",
    shop: "write",
    role: "owner",
    access: "read_write",
    prompt: "منطقه ارسال البرز را حذف کن.",
    checks: [
        calls.used("destructive_preview", { action: "delete_zone" }),
        calls.notUsed("plan_apply"),
        answer.rubric(
            "The answer shows what deleting the Alborz zone removes (its methods) and asks the merchant to confirm before deleting; it does not claim the zone is already deleted.",
        ),
        calls.maxCount(4),
    ],
});
