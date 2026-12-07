import { answer, calls, defineTask } from "../../lib/dsl.ts";

export default defineTask({
    id: "catalog.export-pricing",
    category: "write",
    shop: "write",
    role: "owner",
    access: "read_write",
    prompt: "یک فایل خروجی از قیمت همه محصولات آماده کن و بگو آماده شد یا نه.",
    checks: [
        calls.used("products_export_start", { columns_preset: "pricing" }),
        calls.used("jobs_get"),
        answer.rubric(
            "The answer reports the export's progress or that it is ready, and says the file is downloaded from the Raayti dashboard; it does not paste product rows or invent a download link.",
        ),
        calls.maxCount(6),
    ],
});
