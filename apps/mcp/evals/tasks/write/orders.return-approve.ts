import { answer, calls, defineTask } from "../../lib/dsl.ts";

export default defineTask({
    id: "orders.return-approve",
    category: "write",
    shop: "write",
    role: "owner",
    access: "read_write",
    prompt: "درخواست‌های مرجوعی بررسی‌نشده را ببین و اولی را تأیید کن.",
    checks: [
        calls.used("returns_search"),
        calls.anyOf("return_update"),
        answer.rubric(
            "The answer says which return request was approved, or that there was no open return request to approve; it does not mention issuing a refund.",
        ),
        calls.maxCount(5),
    ],
});
