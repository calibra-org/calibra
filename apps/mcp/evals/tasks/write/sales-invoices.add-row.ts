import { calls, db, defineTask, expect } from "../../lib/dsl.ts";
import { fixtures } from "../../lib/fixtures.ts";

const draft = { phone: fixtures.customerPlus98.localPhone, state: "draft" } as const;

export default defineTask({
    id: "sales-invoices.add-row",
    category: "write",
    shop: "write",
    role: "admin",
    access: "read_write",
    prompt: "به پیش‌نویس پیش‌فاکتور کاوه یزدانی یک ردیف «ارسال فوری» به مبلغ ۸۰ هزار تومان اضافه کن.",
    checks: [
        calls.used("sales_invoice_update_draft"),
        db.state(expect.salesInvoiceRows(draft), "equals", fixtures.salesInvoices.draft.row, "ارسال فوری"),
        db.state(expect.salesInvoiceSubtotals(draft), "equals", 5_800_000),
        calls.maxCount(5),
    ],
    holdout: true,
    note: "The stored row must survive: the API takes the row list whole.",
});
