/**
 * `@raayti/invoicing`: the sales-invoice (فاکتور / پیش‌فاکتور) money model, shared by the API, which
 * is authoritative (every write recomputes and stores the result), and the admin editor's live
 * totals. Pure: integer math on `bigint`, no runtime dependencies, no DOM, no Node-only APIs. The QR
 * encoder lives on the `@raayti/invoicing/qr` subpath. Design: `docs/invoices.md` §3.
 */
export * from "./limits";
export * from "./types";
export { computeInvoice, tryComputeInvoice, InvoiceInputError, roundToStep, wholeTomanPrice, allocate } from "./compute";
export type { InvoiceComputeResult } from "./compute";
export { validateInvoiceInput } from "./validate";
export type { InvoiceValidationPurpose } from "./validate";
export { formatQuantity, parseQuantity } from "./quantity";
export { numberToPersianWords, PERSIAN_WORDS_MAX } from "./words";
