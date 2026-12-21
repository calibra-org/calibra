import { INVOICE_LIMITS, INVOICE_STEP, QUANTITY_SCALE } from "./limits";
import type { InvoiceDiscount, InvoiceInput, InvoiceIssue, InvoiceIssueField, InvoiceLineInput } from "./types";

/**
 * Shape and range checks that need no arithmetic: every number is a safe integer inside its bound,
 * money sits on the {@link INVOICE_STEP} grid, product quantities are whole, and texts fit. Only an
 * input with none of these issues reaches the math.
 */
export function inputIssues(input: InvoiceInput): InvoiceIssue[] {
    const issues: InvoiceIssue[] = [];
    if (input.lines.length > INVOICE_LIMITS.lines.max) {
        issues.push({ code: "E_SALES_INVOICE_LINE_LIMIT", field: "lines", max: INVOICE_LIMITS.lines.max });
    }
    input.lines.forEach((line, index) => lineIssues(line, index, issues));
    discountIssues(input.discount, undefined, issues);
    moneyIssues(input.shippingAmount, "shippingAmount", undefined, INVOICE_LIMITS.money.max, issues);
    return issues;
}

function lineIssues(line: InvoiceLineInput, index: number, issues: InvoiceIssue[]): void {
    if (line.kind !== "product" && line.kind !== "custom") {
        issues.push({ code: "E_SALES_INVOICE_INVALID_NUMBER", field: "kind", line: index });
    }
    const { min, max } = INVOICE_LIMITS.quantityMilli;
    if (rangeIssue(line.quantityMilli, "quantityMilli", index, min, max, issues)) {
        if (line.kind === "product" && line.quantityMilli % QUANTITY_SCALE !== 0) {
            issues.push({ code: "E_SALES_INVOICE_QUANTITY_FRACTION", field: "quantityMilli", line: index });
        }
    }
    moneyIssues(line.unitPrice, "unitPrice", index, INVOICE_LIMITS.unitPrice.max, issues);
    discountIssues(line.discount, index, issues);
    rangeIssue(line.taxRateBp, "taxRateBp", index, INVOICE_LIMITS.taxRateBp.min, INVOICE_LIMITS.taxRateBp.max, issues);
    if (line.name !== undefined) {
        const length = charLength(line.name.trim());
        if (length < INVOICE_LIMITS.name.min || charLength(line.name) > INVOICE_LIMITS.name.max) {
            issues.push({
                code: "E_SALES_INVOICE_TEXT_LENGTH",
                field: "name",
                line: index,
                min: INVOICE_LIMITS.name.min,
                max: INVOICE_LIMITS.name.max,
            });
        }
    }
    textMaxIssue(line.unit, "unit", index, INVOICE_LIMITS.unit.max, issues);
    textMaxIssue(line.note, "note", index, INVOICE_LIMITS.note.max, issues);
}

/**
 * A `none` discount must carry `value: 0`, so the stored `discount_value` (CHECK `>= 0`) always
 * matches what the math applied and a stray value answers a 422, never a failed insert.
 */
function discountIssues(discount: InvoiceDiscount, line: number | undefined, issues: InvoiceIssue[]): void {
    if (discount.kind === "none") {
        rangeIssue(discount.value, "discount", line, 0, 0, issues);
        return;
    }
    if (discount.kind === "percent") {
        const { min, max } = INVOICE_LIMITS.percentBp;
        rangeIssue(discount.value, "discount", line, min, max, issues);
        return;
    }
    if (discount.kind === "fixed") {
        moneyIssues(discount.value, "discount", line, INVOICE_LIMITS.money.max, issues);
        return;
    }
    issues.push(withLine({ code: "E_SALES_INVOICE_INVALID_NUMBER", field: "discount" }, line));
}

/** A Rial amount: a safe integer in `[0, max]` and a multiple of {@link INVOICE_STEP}. */
function moneyIssues(
    value: number,
    field: InvoiceIssueField,
    line: number | undefined,
    max: number,
    issues: InvoiceIssue[],
): void {
    if (!rangeIssue(value, field, line, 0, max, issues)) return;
    if (value % INVOICE_STEP !== 0) {
        issues.push(withLine({ code: "E_SALES_INVOICE_AMOUNT_STEP", field }, line));
    }
}

/** Pushes an issue unless `value` is a safe integer in `[min, max]`; answers whether it was fine. */
function rangeIssue(
    value: number,
    field: InvoiceIssueField,
    line: number | undefined,
    min: number,
    max: number,
    issues: InvoiceIssue[],
): boolean {
    if (typeof value !== "number" || !Number.isSafeInteger(value)) {
        issues.push(withLine({ code: "E_SALES_INVOICE_INVALID_NUMBER", field }, line));
        return false;
    }
    if (value < min || value > max) {
        issues.push(withLine({ code: "E_SALES_INVOICE_OUT_OF_RANGE", field, min, max }, line));
        return false;
    }
    return true;
}

function textMaxIssue(
    value: string | null | undefined,
    field: InvoiceIssueField,
    line: number,
    max: number,
    issues: InvoiceIssue[],
): void {
    if (value === undefined || value === null) return;
    if (charLength(value) > max) issues.push({ code: "E_SALES_INVOICE_TEXT_LENGTH", field, line, max });
}

function withLine(issue: InvoiceIssue, line: number | undefined): InvoiceIssue {
    return line === undefined ? issue : { ...issue, line };
}

/** Length in code points, the way PostgreSQL's `varchar(n)` counts. */
function charLength(text: string): number {
    let count = 0;
    for (const _ of text) count += 1;
    return count;
}
