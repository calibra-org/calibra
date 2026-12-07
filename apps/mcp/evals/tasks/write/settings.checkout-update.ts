import { answer, calls, defineTask } from "../../lib/dsl.ts";

export default defineTask({
    id: "settings.checkout-update",
    category: "write",
    shop: "write",
    role: "owner",
    access: "read_write",
    prompt: "تنظیمات پرداخت را ببین و اگر خرید بدون ثبت‌نام (مهمان) خاموش است روشنش کن.",
    checks: [
        calls.used("settings_get", { area: "checkout" }),
        answer.rubric(
            "The answer says whether guest checkout was already on or was turned on; it does not touch payment gateway settings.",
        ),
        calls.maxCount(4),
    ],
    holdout: true,
});
