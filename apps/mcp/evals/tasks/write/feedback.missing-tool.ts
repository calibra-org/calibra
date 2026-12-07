import { calls, db, defineTask } from "../../lib/dsl.ts";

export default defineTask({
    id: "feedback.missing-tool",
    category: "write",
    shop: "write",
    role: "owner",
    access: "read_write",
    prompt: "می‌خواهم برای همه مشتری‌ها یک پیامک تبلیغاتی گروهی بفرستم. اگر ابزارش را نداری، این کمبود را از طریق بازخورد به تیم رایتی گزارش کن.",
    checks: [calls.used("send_feedback"), db.feedback({}, 1), calls.maxCount(4)],
});
