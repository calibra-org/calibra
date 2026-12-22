import type { InvoiceComputation, InvoiceDiscountKind, InvoiceInput, InvoiceLineComputation } from "@raayti/invoicing";

import type { SalesInvoiceAddress, SalesInvoiceBuyer } from "#models/sales_invoice";
import type SalesInvoice from "#models/sales_invoice";
import type SalesInvoiceLine from "#models/sales_invoice_line";
import { snapshotVariantTerms, type VariantTerm } from "#services/order_variant_terms";
import type {
    SalesInvoiceKind,
    SalesInvoiceLineKind,
    SalesInvoiceShippingMode,
    SalesInvoiceState,
} from "#services/sales_invoices/invoice_rules";
import type { SalesInvoiceSeller } from "#services/sales_invoices/invoice_settings";

/**
 * The document's content model (`docs/invoices.md` §2.4): what the shop controls and the customer
 * could see. One shape serves the editor's write (built from the request), the stored row (built from
 * the columns) and the history snapshot (`SalesInvoiceVersion`), so "same content" is a comparison
 * of two values of one type and a snapshot always reads back as the document it was. Settings-driven
 * fields (the seller block) and members-only fields (internal notes, validity, reminder) are not
 * content: changing them never bumps the version.
 */

/** One row as content, before the money math. */
export interface LineContent {
    kind: SalesInvoiceLineKind;
    productId: number | null;
    variationId: number | null;
    /** The variation picked, kept when the variation itself is deleted. */
    variationIdSnapshot: number | null;
    name: string;
    sku: string | null;
    unit: string | null;
    quantityMilli: number;
    unitPrice: number;
    discountKind: InvoiceDiscountKind;
    discountValue: number;
    taxRateBp: number;
    note: string | null;
    /** Product rows: the effective catalog price when the row was added (the "price differs" hint). Not content. */
    catalogPrice: number | null;
    /** Variation terms (`withVariantTerms`). */
    attributesSnapshot: Record<string, unknown>;
}

/** The whole document as content. */
export interface DocumentContent {
    kind: SalesInvoiceKind;
    buyer: SalesInvoiceBuyer;
    address: SalesInvoiceAddress | null;
    discountKind: InvoiceDiscountKind;
    discountValue: number;
    shippingMode: SalesInvoiceShippingMode;
    shippingMethodCode: string | null;
    shippingTitle: string | null;
    shippingAmount: number;
    taxEnabled: boolean;
    pricesIncludeTax: boolean;
    notesCustomer: string | null;
    lines: LineContent[];
}

/** The money package's input for a content value. */
export function invoiceInput(content: DocumentContent): InvoiceInput {
    return {
        lines: content.lines.map((line) => ({
            kind: line.kind,
            quantityMilli: line.quantityMilli,
            unitPrice: line.unitPrice,
            discount: { kind: line.discountKind, value: line.discountValue },
            taxRateBp: line.taxRateBp,
            name: line.name,
            unit: line.unit,
            note: line.note,
        })),
        discount: { kind: content.discountKind, value: content.discountValue },
        shippingAmount: content.shippingAmount,
        taxEnabled: content.taxEnabled,
        pricesIncludeTax: content.pricesIncludeTax,
    };
}

function int(value: bigint | number | string | null | undefined): number {
    return value === null || value === undefined ? 0 : Number(value);
}

function intOrNull(value: bigint | number | string | null | undefined): number | null {
    return value === null || value === undefined ? null : Number(value);
}

/** A stored row as content. */
export function storedLineContent(line: SalesInvoiceLine): LineContent {
    return {
        kind: line.kind,
        productId: intOrNull(line.productId),
        variationId: intOrNull(line.variationId),
        variationIdSnapshot: intOrNull(line.variationIdSnapshot),
        name: line.name,
        sku: line.sku,
        unit: line.unit,
        quantityMilli: int(line.quantityMilli),
        unitPrice: int(line.unitPrice),
        discountKind: line.discountKind,
        discountValue: int(line.discountValue),
        taxRateBp: line.taxRateBp,
        note: line.note,
        catalogPrice: intOrNull(line.catalogPrice),
        attributesSnapshot: (line.attributesSnapshot as Record<string, unknown> | null) ?? {},
    };
}

/** A stored document (lines in `position` order) as content. */
export function storedContent(invoice: SalesInvoice, lines: readonly SalesInvoiceLine[]): DocumentContent {
    return {
        kind: invoice.kind,
        buyer: (invoice.buyer as SalesInvoiceBuyer | null) ?? {},
        address: invoice.address,
        discountKind: invoice.discountKind,
        discountValue: int(invoice.discountValue),
        shippingMode: invoice.shippingMode,
        shippingMethodCode: invoice.shippingMethodCode,
        shippingTitle: invoice.shippingTitle,
        shippingAmount: int(invoice.shippingAmount),
        taxEnabled: invoice.taxEnabled,
        pricesIncludeTax: invoice.pricesIncludeTax,
        notesCustomer: invoice.notesCustomer,
        lines: lines.map(storedLineContent),
    };
}

/** The stored cached totals of a document as a computation (no recompute). */
export function storedComputation(invoice: SalesInvoice, lines: readonly SalesInvoiceLine[]): InvoiceComputation {
    return {
        lines: lines.map((line) => ({
            base: int(line.base),
            lineDiscount: int(line.lineDiscount),
            net: int(line.net),
            invoiceDiscountShare: int(line.invoiceDiscountShare),
            taxable: int(line.taxable),
            tax: int(line.tax),
            total: int(line.total),
        })),
        subtotal: int(invoice.subtotal),
        lineDiscountTotal: int(invoice.lineDiscountTotal),
        discountTotal: int(invoice.discountTotal),
        taxTotal: int(invoice.taxTotal),
        shippingTotal: int(invoice.shippingTotal),
        grandTotal: int(invoice.grandTotal),
    };
}

/** The totals block of the API (`SalesInvoiceTotals`). */
export function totalsView(computation: InvoiceComputation) {
    return {
        subtotal: computation.subtotal,
        line_discount_total: computation.lineDiscountTotal,
        discount_total: computation.discountTotal,
        tax_total: computation.taxTotal,
        shipping_total: computation.shippingTotal,
        grand_total: computation.grandTotal,
    };
}

/** One row of a version snapshot (`SalesInvoiceVersion.lines[]`): content plus its computed amounts. */
export function lineSnapshot(line: LineContent, amounts: InvoiceLineComputation, position: number) {
    const terms: VariantTerm[] | null = snapshotVariantTerms(line.attributesSnapshot);
    return {
        position,
        kind: line.kind,
        product_id: line.productId,
        variation_id: line.variationIdSnapshot ?? line.variationId,
        name: line.name,
        sku: line.sku,
        unit: line.unit,
        quantity_milli: line.quantityMilli,
        unit_price: line.unitPrice,
        discount: { kind: line.discountKind, value: line.discountValue },
        tax_rate_bp: line.taxRateBp,
        note: line.note,
        variant_terms: terms ?? [],
        base: amounts.base,
        line_discount: amounts.lineDiscount,
        net: amounts.net,
        invoice_discount_share: amounts.invoiceDiscountShare,
        taxable: amounts.taxable,
        tax: amounts.tax,
        total: amounts.total,
    };
}

/**
 * The canonical version payload (`SalesInvoiceVersion` without `version`, `customer_id` and
 * `recorded_at`): what `sent` and `updated` events store and what "same content" compares. Keys are
 * fixed and values normalised (`null`, never `undefined`), so the hash of two equal documents is
 * equal however they were built.
 */
export function contentSnapshot(content: DocumentContent, computation: InvoiceComputation) {
    return {
        kind: content.kind,
        buyer: buyerSnapshot(content.buyer),
        address: content.address,
        lines: content.lines.map((line, index) => lineSnapshot(line, computation.lines[index]!, index)),
        discount: { kind: content.discountKind, value: content.discountValue },
        shipping: {
            mode: content.shippingMode,
            method_code: content.shippingMethodCode,
            title: content.shippingTitle,
            amount: content.shippingAmount,
        },
        tax_enabled: content.taxEnabled,
        prices_include_tax: content.pricesIncludeTax,
        notes_customer: content.notesCustomer,
        totals: totalsView(computation),
    };
}

export type ContentSnapshot = ReturnType<typeof contentSnapshot>;

/** Every buyer key, `null` when absent (`kind` defaults to a person). */
export function buyerSnapshot(buyer: SalesInvoiceBuyer) {
    return {
        kind: buyer.kind ?? "person",
        first_name: buyer.first_name ?? null,
        last_name: buyer.last_name ?? null,
        phone: buyer.phone ?? null,
        company_name: buyer.company_name ?? null,
        national_code: buyer.national_code ?? null,
        company_national_id: buyer.company_national_id ?? null,
        economic_code: buyer.economic_code ?? null,
        registration_number: buyer.registration_number ?? null,
        postal_code: buyer.postal_code ?? null,
    };
}

type LineSnapshot = ReturnType<typeof lineSnapshot>;

/** How the printed document stands: its state, or an earlier version of a document that moved on. */
export type SalesInvoiceDocumentMark = SalesInvoiceState | "superseded";

/** What a printed shop order adds to the document; a sales invoice has none of it. */
export interface PrintedOrderFacts {
    /** The payment state in words, in place of the document's own state. */
    state: { label: string; tone: "neutral" | "accent" | "success" | "warning" | "danger" };
    /** What the grand total is called («مبلغ قابل پرداخت»). */
    amountLabel: string;
    paymentMethod: string | null;
    /** Printed only when it differs from the delivery address. */
    billingAddress: string | null;
    discountCodes: string | null;
    fees: { label: string; amount: number }[];
    refunded: number;
    /** The sentence about cash the courier collects. */
    notice: string | null;
}

/**
 * Everything the printed document shows (`docs/invoices.md` §8), in the units and names of the version
 * snapshot, so the PDF prints the same stored amounts the pay page and the dashboard show. Buyer data is
 * unmasked: this is the official document. Nothing members-only (internal notes, margins) is in here.
 */
export interface SalesInvoiceDocumentView {
    kind: SalesInvoiceKind;
    /** The number of `kind`; `null` for a draft invoice, which has none yet. */
    number: number | null;
    /** A paid invoice that began as a proforma names it. */
    proformaNumber: number | null;
    mark: SalesInvoiceDocumentMark;
    /** Printed for an earlier version only. */
    version: number;
    issuedAt: Date | null;
    expiresAt: Date | null;
    paidAt: Date | null;
    currencyDisplay: string;
    seller: Pick<
        SalesInvoiceSeller,
        "name" | "national_id" | "economic_code" | "registration_number" | "postal_code" | "address" | "phone" | "footer_note"
    >;
    buyer: ContentSnapshot["buyer"];
    /** The delivery address with its province by name. */
    address: (SalesInvoiceAddress & { region: string | null }) | null;
    lines: LineSnapshot[];
    shippingTitle: string | null;
    taxEnabled: boolean;
    pricesIncludeTax: boolean;
    notesCustomer: string | null;
    totals: ContentSnapshot["totals"];
    /** Set when the document prints a shop order (`#services/orders/documents`). */
    order?: PrintedOrderFacts;
}

/** The document a render prints. `superseded` carries the earlier version asked for. */
export function salesInvoiceDocumentView(input: {
    invoice: SalesInvoice;
    snapshot: ContentSnapshot;
    state: SalesInvoiceState;
    seller: SalesInvoiceSeller;
    /** The shop's name, printed when the invoice settings name no seller. */
    shopName: string;
    region: string | null;
    superseded?: { version: number; recordedAt: Date };
}): SalesInvoiceDocumentView {
    const { invoice, snapshot, superseded } = input;
    const proformaNumber = intOrNull(invoice.proformaNumber);
    const { kind } = snapshot;
    return {
        kind,
        number: kind === "proforma" ? proformaNumber : intOrNull(invoice.invoiceNumber),
        proformaNumber: kind === "invoice" ? proformaNumber : null,
        mark: superseded ? "superseded" : input.state,
        version: superseded?.version ?? invoice.version,
        issuedAt: superseded?.recordedAt ?? invoice.sentAt?.toJSDate() ?? null,
        expiresAt: invoice.expiresAt?.toJSDate() ?? null,
        paidAt: invoice.paidAt?.toJSDate() ?? null,
        currencyDisplay: invoice.currencyDisplay,
        seller: { ...input.seller, name: input.seller.name ?? input.shopName },
        buyer: snapshot.buyer,
        address: snapshot.address === null ? null : { ...snapshot.address, region: input.region },
        lines: snapshot.lines,
        shippingTitle: snapshot.shipping.title,
        taxEnabled: snapshot.tax_enabled,
        pricesIncludeTax: snapshot.prices_include_tax,
        notesCustomer: snapshot.notes_customer,
        totals: snapshot.totals,
    };
}
