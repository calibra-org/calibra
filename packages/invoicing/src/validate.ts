import { tryComputeInvoice } from "./compute";
import { INVOICE_LIMITS } from "./limits";
import type { InvoiceInput, InvoiceIssue } from "./types";

/**
 * What the input is checked for. `save` is any write, a draft included (a draft may have no lines
 * and a zero total). `send` adds what sending and paying need: at least one line and a total above
 * zero.
 */
export type InvoiceValidationPurpose = "save" | "send";

/**
 * Every issue with the money input, in a stable order: shape and range first, then the math
 * (a discount larger than what it discounts, a total too large), then the send-only rules. A send
 * of an empty document always reports `E_SALES_INVOICE_EMPTY`, even next to other issues. An
 * empty array means {@link computeInvoice} accepts the input.
 */
export function validateInvoiceInput(input: InvoiceInput, options: { purpose?: InvoiceValidationPurpose } = {}): InvoiceIssue[] {
    const result = tryComputeInvoice(input);
    const issues = result.ok ? [] : [...result.issues];
    if (options.purpose !== "send") return issues;
    if (input.lines.length < INVOICE_LIMITS.lines.min) {
        issues.push({ code: "E_SALES_INVOICE_EMPTY", field: "lines", min: INVOICE_LIMITS.lines.min });
    }
    if (issues.length > 0 || !result.ok) return issues;
    if (result.computation.grandTotal <= 0) return [{ code: "E_SALES_INVOICE_TOTAL_ZERO", field: "grandTotal" }];
    return [];
}
