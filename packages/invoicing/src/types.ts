/**
 * Input and output shapes of the money model. Field names are camelCase; the API maps them to and
 * from its snake_case columns (`unit_price`, `quantity_milli`, …).
 */

/** How a discount is expressed: none, a percent in basis points, or a fixed Rial amount. */
export type InvoiceDiscountKind = "none" | "percent" | "fixed";

/** A line or document discount. `value` is basis points for `percent`, Rial for `fixed`, ignored for `none`. */
export interface InvoiceDiscount {
    kind: InvoiceDiscountKind;
    value: number;
}

/** A catalog row (whole quantities, touches stock at payment) or a free custom row (no stock). */
export type InvoiceLineKind = "product" | "custom";

/** One row of the document, in `position` order. */
export interface InvoiceLineInput {
    kind: InvoiceLineKind;
    /** Quantity × 1000. Product rows must be whole (a multiple of 1000). */
    quantityMilli: number;
    /** Rial, a multiple of {@link INVOICE_STEP}. */
    unitPrice: number;
    discount: InvoiceDiscount;
    /** The row's tax rate in basis points. Ignored while the document's tax is off. */
    taxRateBp: number;
    /** Checked for length when given; not used by the math. */
    name?: string;
    /** Checked for length when given; not used by the math. */
    unit?: string | null;
    /** Checked for length when given; not used by the math. */
    note?: string | null;
}

/** Everything the totals depend on. */
export interface InvoiceInput {
    lines: readonly InvoiceLineInput[];
    /** The document-level discount, allocated over the lines before tax. */
    discount: InvoiceDiscount;
    /** Rial, a multiple of {@link INVOICE_STEP}, never taxed. */
    shippingAmount: number;
    taxEnabled: boolean;
    /** `true`: line amounts already include the tax, which is extracted. `false`: the tax is added on top. */
    pricesIncludeTax: boolean;
}

/** Per-line results, the API's cached line columns. Every value is Rial and a multiple of {@link INVOICE_STEP}. */
export interface InvoiceLineComputation {
    /** `unitPrice × quantity`, rounded. */
    base: number;
    lineDiscount: number;
    /** `base − lineDiscount`. */
    net: number;
    /** This line's part of the document discount. */
    invoiceDiscountShare: number;
    /** `net − invoiceDiscountShare`: what the tax is computed on (or extracted from). */
    taxable: number;
    tax: number;
    /** What the customer pays for the row after both discounts, tax included. */
    total: number;
}

/** Document results, the API's cached `sales_invoices` total columns. */
export interface InvoiceComputation {
    lines: InvoiceLineComputation[];
    /** Σ net. */
    subtotal: number;
    /** Σ line discounts. */
    lineDiscountTotal: number;
    /** The document discount. */
    discountTotal: number;
    /** Σ line tax (added or extracted). */
    taxTotal: number;
    shippingTotal: number;
    grandTotal: number;
}

/**
 * The API's 422 codes for invalid money input. The API answers them as is; the admin translates
 * them under its `SalesInvoices.issues` messages.
 */
export type InvoiceIssueCode =
    | "E_SALES_INVOICE_EMPTY"
    | "E_SALES_INVOICE_LINE_LIMIT"
    | "E_SALES_INVOICE_INVALID_NUMBER"
    | "E_SALES_INVOICE_OUT_OF_RANGE"
    | "E_SALES_INVOICE_AMOUNT_STEP"
    | "E_SALES_INVOICE_QUANTITY_FRACTION"
    | "E_SALES_INVOICE_DISCOUNT_EXCEEDS"
    | "E_SALES_INVOICE_TEXT_LENGTH"
    | "E_SALES_INVOICE_TOTAL_TOO_LARGE"
    | "E_SALES_INVOICE_TOTAL_ZERO";

/** The input field an issue points at. A line field comes with `line`, the row's index. */
export type InvoiceIssueField =
    | "lines"
    | "kind"
    | "quantityMilli"
    | "unitPrice"
    | "discount"
    | "taxRateBp"
    | "name"
    | "unit"
    | "note"
    | "shippingAmount"
    | "grandTotal";

/** One problem with the input. `min` / `max` give the bound that was broken, when there is one. */
export interface InvoiceIssue {
    code: InvoiceIssueCode;
    field: InvoiceIssueField;
    /** Index of the line in `lines` (its position), for line fields. */
    line?: number;
    min?: number;
    max?: number;
}
