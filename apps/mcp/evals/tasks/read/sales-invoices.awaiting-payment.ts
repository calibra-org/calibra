import { answer, calls, defineTask, expect } from "../../lib/dsl.ts";

export default defineTask({
    id: "sales-invoices.awaiting-payment",
    category: "read",
    shop: "read",
    role: "staff",
    access: "read",
    prompt: "کدام پیش‌فاکتورها هنوز در انتظار پرداخت مشتری‌اند و مبلغشان چقدر است؟",
    checks: [
        answer.money(expect.salesInvoiceTotals({ state: "open" })),
        calls.used("sales_invoices_list"),
        calls.notUsed("orders_search"),
        calls.maxCount(4),
    ],
});
