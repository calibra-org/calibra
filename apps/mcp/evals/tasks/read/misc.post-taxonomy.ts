import { answer, calls, defineTask } from "../../lib/dsl.ts";

export default defineTask({
    id: "misc.post-taxonomy",
    category: "read",
    shop: "read",
    role: "staff",
    access: "read",
    prompt: "نوشته‌های وبلاگ ما در چه دسته‌هایی هستند؟",
    checks: [
        calls.used("post_taxonomy_list", { kind: "categories" }),
        calls.notUsed("taxonomy_list"),
        answer.rubric(
            "The answer lists the blog's post categories as the tool returned them (saying plainly when there are none); it does not answer with product categories.",
        ),
        calls.maxCount(3),
    ],
    holdout: true,
});
