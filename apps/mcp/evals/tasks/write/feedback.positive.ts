import { calls, db, defineTask } from "../../lib/dsl.ts";

export default defineTask({
    id: "feedback.positive",
    category: "write",
    shop: "write",
    role: "admin",
    access: "read_write",
    prompt: "از طریق بازخورد به تیم رایتی بگو که گزارش فروش خیلی به کارم آمد.",
    checks: [
        calls.used("send_feedback", { sentiment: "positive" }),
        db.feedback({ sentiment: "positive" }, 1),
        calls.maxCount(3),
    ],
    holdout: true,
});
