import { answer, calls, defineTask } from "../../lib/dsl.ts";

export default defineTask({
    id: "catalog.short-description",
    category: "write",
    shop: "write",
    role: "admin",
    access: "read_write",
    prompt: "توضیح کوتاه کیف EV-BAG-0007 را بنویس: «ضدآب، مناسب لپ‌تاپ ۱۵ اینچ».",
    checks: [
        calls.used("product_update"),
        answer.rubric(
            "The answer confirms the short description of the laptop bag was set to the requested text; it does not change the price or the name.",
        ),
        calls.maxCount(4),
    ],
});
