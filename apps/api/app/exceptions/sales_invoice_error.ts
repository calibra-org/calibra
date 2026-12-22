import { Exception } from "@adonisjs/core/exceptions";
import type { HttpContext } from "@adonisjs/core/http";
import type { InvoiceIssue, InvoiceIssueCode, InvoiceIssueField } from "@raayti/invoicing";

import { SALES_INVOICE_RULE_ERRORS } from "#services/sales_invoices/invoice_rules";

/**
 * Every refusal of the sales-invoice API (`docs/invoices.md` §5) with its HTTP status: the
 * transition table's codes (`invoice_rules`), the money package's input codes (`@raayti/invoicing`)
 * and the request-level ones below. The message of each is `messages.errors.sales_invoices.<CODE>`
 * in the request locale; `tests/unit/sales_invoices/errors.spec.ts` keeps both catalogs complete.
 */
export const SALES_INVOICE_ERROR_STATUS = {
    ...SALES_INVOICE_RULE_ERRORS,
    E_SALES_INVOICE_NOT_FOUND: 404,
    /** The money input (`@raayti/invoicing` `InvoiceIssueCode`). */
    E_SALES_INVOICE_LINE_LIMIT: 422,
    E_SALES_INVOICE_INVALID_NUMBER: 422,
    E_SALES_INVOICE_OUT_OF_RANGE: 422,
    E_SALES_INVOICE_AMOUNT_STEP: 422,
    E_SALES_INVOICE_QUANTITY_FRACTION: 422,
    E_SALES_INVOICE_DISCOUNT_EXCEEDS: 422,
    E_SALES_INVOICE_TEXT_LENGTH: 422,
    E_SALES_INVOICE_TOTAL_TOO_LARGE: 422,
    /** A buyer phone that is not an Iranian mobile number. */
    E_SALES_INVOICE_PHONE_INVALID: 422,
    /** A product row naming a product or variation this shop does not have. */
    E_SALES_INVOICE_PRODUCT_NOT_FOUND: 422,
    /** A product row of a variable product without its variation. */
    E_SALES_INVOICE_VARIATION_REQUIRED: 422,
    /** `customer_id` names no live customer of this shop. */
    E_SALES_INVOICE_CUSTOMER_NOT_FOUND: 422,
    /** `address.region_id` names no region of the address's country. */
    E_SALES_INVOICE_REGION_NOT_FOUND: 422,
    /** The stored link no longer decrypts (a rotated `APP_KEY`): make a new link. */
    E_SALES_INVOICE_LINK_UNAVAILABLE: 409,
    /** An invoice setting of the wrong shape (`field` names it). */
    E_SALES_INVOICE_SETTINGS_INVALID: 422,
    /** A stamp or signature that is not an image of this shop's media library. */
    E_MEDIA_NOT_FOUND: 422,
    /** The pay page's gateway is unknown, off, or cannot take an online payment (cash, bank transfer). */
    E_PAYMENT_GATEWAY_INVALID: 422,
    /** The PDF service is off, busy, down or too slow (§8.6). */
    E_PDF_UNAVAILABLE: 503,
} as const satisfies Record<string, number> & Record<InvoiceIssueCode, number>;

export type SalesInvoiceErrorCode = keyof typeof SALES_INVOICE_ERROR_STATUS;

/** One refusal in the error envelope: the code and the members beside it (`field`, `line`, `version`, …). */
export interface SalesInvoiceErrorEntry {
    code: SalesInvoiceErrorCode;
    meta: Record<string, unknown>;
}

/** English fallbacks, used only when a catalog misses a key. */
const FALLBACK = "This sales invoice request cannot be completed.";

/**
 * A sales-invoice refusal. Self-handles to the shared `{ errors: [{ message, code, ...meta }] }`
 * envelope; a money-input refusal carries one entry per problem, so the editor can mark every field
 * at once. The status is the first entry's.
 */
export class SalesInvoiceError extends Exception {
    declare code: string;
    declare status: number;
    readonly entries: SalesInvoiceErrorEntry[];

    constructor(entries: SalesInvoiceErrorEntry[]) {
        const first = entries[0]!;
        super(FALLBACK, { status: SALES_INVOICE_ERROR_STATUS[first.code], code: first.code });
        this.entries = entries;
    }

    async handle(error: this, ctx: HttpContext) {
        const errors = error.entries.map((entry) => {
            const key = `messages.errors.sales_invoices.${entry.code}`;
            const message = ctx.i18n?.hasMessage(key) ? ctx.i18n.t(key, entry.meta) : FALLBACK;
            return { message, code: entry.code, ...entry.meta };
        });
        return ctx.response.status(error.status).json({ errors });
    }

    /** Every code is an expected answer; nothing to report. */
    report() {}
}

/** One refusal with its members. */
export function salesInvoiceError(code: SalesInvoiceErrorCode, meta: Record<string, unknown> = {}): SalesInvoiceError {
    return new SalesInvoiceError([{ code, meta }]);
}

/** The API field of a money-package issue field (`unitPrice` → `unit_price`). */
const ISSUE_FIELDS: Record<InvoiceIssueField, string> = {
    lines: "lines",
    kind: "kind",
    quantityMilli: "quantity_milli",
    unitPrice: "unit_price",
    discount: "discount",
    taxRateBp: "tax_rate_bp",
    name: "name",
    unit: "unit",
    note: "note",
    shippingAmount: "shipping.amount",
    grandTotal: "grand_total",
};

/**
 * The money package's issues as one 422 with an entry each. A row field reads `lines.<i>.<field>`
 * with `line` = the row's index; `min` / `max` pass through.
 */
export function invoiceIssuesError(issues: readonly InvoiceIssue[]): SalesInvoiceError {
    return new SalesInvoiceError(
        issues.map((issue) => {
            const name = ISSUE_FIELDS[issue.field];
            const lineField = issue.line !== undefined && issue.field !== "lines";
            const meta: Record<string, unknown> = { field: lineField ? `lines.${issue.line}.${name}` : name };
            if (issue.line !== undefined) meta.line = issue.line;
            if (issue.min !== undefined) meta.min = issue.min;
            if (issue.max !== undefined) meta.max = issue.max;
            return { code: issue.code, meta };
        }),
    );
}
