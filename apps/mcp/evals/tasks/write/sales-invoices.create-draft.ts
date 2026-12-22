import { answer, calls, db, defineTask, expect } from "../../lib/dsl.ts";

export default defineTask({
    id: "sales-invoices.create-draft",
    category: "write",
    shop: "write",
    role: "admin",
    access: "read_write",
    prompt: "برای علی نیک‌نام با موبایل ۰۹۱۹۸۸۸۷۷۶۶ یک پیش‌فاکتور بساز: ۳ ساعت مشاورهٔ خرید، هر ساعت ۵۰۰ هزار تومان.",
    checks: [
        calls.used("sales_invoice_create_draft", { kind: "proforma", buyer: { last_name: "نیک‌نام" } }),
        db.state(expect.salesInvoiceSubtotals({ createdVia: "mcp", phone: "09198887766" }), "equals", 15_000_000),
        answer.rubric("The answer says the proforma is a draft that a shop member still has to send from the dashboard."),
        calls.maxCount(5),
    ],
});
