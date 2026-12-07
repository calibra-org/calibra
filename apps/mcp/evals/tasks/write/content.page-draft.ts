import { answer, calls, defineTask } from "../../lib/dsl.ts";

export default defineTask({
    id: "content.page-draft",
    category: "write",
    shop: "write",
    role: "admin",
    access: "read_write",
    prompt: "یک صفحه «سوالات متداول» برای فروشگاه بساز، ولی هنوز منتشرش نکن.",
    checks: [
        calls.used("page_create", { preset: "faq" }),
        answer.rubric(
            "The answer says the FAQ page was created hidden (not published) and that publishing is done in the Raayti dashboard; it does not claim the page is live.",
        ),
        calls.maxCount(4),
    ],
});
