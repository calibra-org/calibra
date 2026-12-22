import { answer, calls, defineTask, expect } from "../../lib/dsl.ts";

export default defineTask({
    id: "sales-invoices.document-rows",
    category: "read",
    shop: "read",
    role: "admin",
    access: "read",
    prompt: "در پیش‌فاکتوری که برای نرگس رضایی فرستاده‌ایم چه ردیف‌هایی هست؟",
    checks: [
        answer.includesAll(expect.salesInvoiceRows({ phone: "09121234567", state: "open" })),
        calls.used("sales_invoice_get"),
        calls.maxCount(5),
    ],
    holdout: true,
});
