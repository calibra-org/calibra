import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import { formatQuantity, type InvoiceComputation, roundToStep } from "@raayti/invoicing";
import * as Sentry from "@sentry/node";
import { DateTime } from "luxon";
import { randomBytes } from "node:crypto";

import { OrderStatus } from "#enums/order_status";
import Order from "#models/order";
import OrderAddress from "#models/order_address";
import OrderAddressIranExtension from "#models/order_address_iran_extension";
import OrderCouponLine from "#models/order_coupon_line";
import OrderLineItem from "#models/order_line_item";
import OrderLineItemTax from "#models/order_line_item_tax";
import OrderShippingLine from "#models/order_shipping_line";
import OrderTaxLine from "#models/order_tax_line";
import type { SalesInvoiceAddress, SalesInvoiceBuyer } from "#models/sales_invoice";
import type SalesInvoice from "#models/sales_invoice";
import type SalesInvoiceLine from "#models/sales_invoice_line";
import { type DocumentContent, storedComputation, storedContent } from "#services/sales_invoices/document_view";
import { MANUAL_DISCOUNT_LINE_KIND, SALES_INVOICE_ORDER_SOURCE } from "#services/sales_invoices/invoice_rules";
import { persianDigits } from "#services/sales_invoices/share_texts";
import { nextNumber } from "#services/tenant_numbering_service";

/**
 * The order a document is paid through (`docs/invoices.md` §4.3). It writes the document's stored
 * `computeInvoice` results in checkout's line meaning (`total` = what the customer pays for the row,
 * VAT included, before the document discount; tax only on the order header) and never recomputes, so
 * refunds, the order PDFs and the reports read a document order like any other. The mapping itself is
 * pure ({@link orderMapping}) and reconciled against `calculateTotals` in
 * `tests/unit/sales_invoices/order_builder.spec.ts`.
 */

/** «تخفیف فاکتور», the document discount's line on the order. */
export const DOCUMENT_DISCOUNT_LABEL = "تخفیف فاکتور";

/** `order_shipping_lines.method_code_snapshot` when the shipping amount was typed, not a shop method. */
const TYPED_SHIPPING_CODE = "sales_invoice";

export interface OrderLineMapping {
    productId: number | null;
    variationId: number | null;
    nameSnapshot: string;
    skuSnapshot: string | null;
    quantity: number;
    priceSnapshot: number;
    subtotal: number;
    total: number;
    /** The row's VAT, kept in `order_line_item_taxes` and the attributes, never in `total_tax`. */
    tax: number;
    attributesSnapshot: Record<string, unknown>;
}

export interface OrderMapping {
    lines: OrderLineMapping[];
    discount: number;
    shipping: { methodCode: string; title: string; total: number } | null;
    taxLines: Array<{ rateBp: number; code: string; label: string; percent: string; total: number }>;
    itemsTotal: number;
    taxTotal: number;
    shippingTotal: number;
    grandTotal: number;
}

/** Cut to `max` characters without splitting one. */
function clip(value: string, max: number): string {
    const characters = [...value];
    return characters.length <= max ? value : characters.slice(0, max).join("");
}

/** The document's content and stored amounts as order rows (§4.3's table). Pure. */
export function orderMapping(content: DocumentContent, computation: InvoiceComputation): OrderMapping {
    const inclusive = content.pricesIncludeTax || !content.taxEnabled;
    const taxByRate = new Map<number, number>();
    const lines = content.lines.map((line, index): OrderLineMapping => {
        const amounts = computation.lines[index]!;
        const rateBp = content.taxEnabled ? line.taxRateBp : 0;
        if (rateBp > 0) taxByRate.set(rateBp, (taxByRate.get(rateBp) ?? 0) + amounts.tax);
        const paid = inclusive ? amounts.net : amounts.net + amounts.tax;
        const whole = line.quantityMilli % 1000 === 0;
        const quantity = whole ? line.quantityMilli / 1000 : 1;
        const unitTax = inclusive ? 0 : Number(roundToStep(BigInt(line.unitPrice) * BigInt(rateBp), 10_000n));
        const price = whole ? line.unitPrice + unitTax : paid;
        const amountText = [formatQuantity(line.quantityMilli, "fa"), line.unit].filter(Boolean).join(" ");
        const suffix = whole ? "" : ` (${amountText})`;
        return {
            productId: line.productId,
            variationId: line.variationId,
            nameSnapshot: `${clip(line.name, 255 - [...suffix].length)}${suffix}`,
            skuSnapshot: line.sku === null ? null : clip(line.sku, 120),
            quantity,
            priceSnapshot: price,
            subtotal: price * quantity,
            total: paid,
            tax: amounts.tax,
            attributesSnapshot: {
                ...line.attributesSnapshot,
                source: SALES_INVOICE_ORDER_SOURCE,
                unit: line.unit,
                quantity_milli: line.quantityMilli,
                unit_price: line.unitPrice,
                line_discount: amounts.lineDiscount,
                tax_rate_bp: rateBp,
                tax: amounts.tax,
                note: line.note,
            },
        };
    });
    const hasShipping = computation.shippingTotal > 0 || content.shippingMode !== "none";
    return {
        lines,
        discount: computation.discountTotal,
        shipping: hasShipping
            ? {
                  methodCode: clip(content.shippingMethodCode ?? TYPED_SHIPPING_CODE, 64),
                  title: clip(content.shippingTitle ?? "", 200),
                  total: computation.shippingTotal,
              }
            : null,
        taxLines: [...taxByRate].map(([rateBp, total]) => ({
            rateBp,
            code: `sales-invoice-vat-${rateBp}`,
            label: `مالیات بر ارزش افزوده ${persianDigits(String(rateBp / 100)).replace(".", "٫")}٪`,
            percent: String(rateBp / 100),
            total,
        })),
        itemsTotal: lines.reduce((sum, line) => sum + line.total, 0),
        taxTotal: computation.taxTotal,
        shippingTotal: computation.shippingTotal,
        grandTotal: computation.grandTotal,
    };
}

/** What the order's own totals add up to: the number `AdminOrderEditController.calculateTotals` would give. */
export function mappedGrandTotal(mapping: OrderMapping): number {
    return mapping.itemsTotal + mapping.shippingTotal - mapping.discount;
}

/** The gateway the customer chose, as the order snapshots it. */
export interface OrderGateway {
    id: number;
    code: string;
}

/**
 * Writes `invoice`'s order on `trx`: a new `draft`, or `existing` rewritten in place (its rows are
 * replaced; the caller released its stock first). The caller moves the status through the state
 * machine. Throws, and reports, when the rows do not add up to the document's total: a mismatched
 * payable order is never created.
 */
export async function buildSalesInvoiceOrder(
    invoice: SalesInvoice,
    documentLines: readonly SalesInvoiceLine[],
    gateway: OrderGateway,
    trx: TransactionClientContract,
    existing: Order | null = null,
): Promise<Order> {
    const content = storedContent(invoice, documentLines);
    const mapping = orderMapping(content, storedComputation(invoice, documentLines));
    if (mappedGrandTotal(mapping) !== mapping.grandTotal) {
        Sentry.captureMessage("sales_invoice_order_total_mismatch", {
            level: "error",
            extra: {
                invoice_id: Number(invoice.id),
                version: invoice.version,
                invoice_total: mapping.grandTotal,
                order_total: mappedGrandTotal(mapping),
            },
        });
        throw new Error(`Sales invoice ${invoice.id} v${invoice.version} does not reconcile with its order`);
    }

    const order = existing ?? new Order();
    order.useTransaction(trx);
    if (existing) {
        await clearRows(Number(existing.id), trx);
    } else {
        order.status = OrderStatus.Draft;
        order.orderNumber = await nextNumber("order", { client: trx });
        order.orderKey = randomBytes(16).toString("hex");
        order.createdVia = SALES_INVOICE_ORDER_SOURCE;
        order.attributes = {};
    }
    order.createdAt = DateTime.utc();
    order.customerId = invoice.customerId;
    order.billingEmail = null;
    order.placedByStaff = false;
    order.currency = invoice.currency;
    order.currencyDisplay = invoice.currencyDisplay;
    order.pricesIncludeTax = true;
    order.customerNote = invoice.notesCustomer;
    order.paymentGatewayIdSnapshot = gateway.id;
    order.paymentMethodCodeSnapshot = gateway.code;
    order.paymentMethodTitleSnapshot = gateway.code;
    order.itemsTotal = mapping.itemsTotal;
    order.itemsTaxTotal = 0;
    order.taxTotal = mapping.taxTotal;
    order.shippingTotal = mapping.shippingTotal;
    order.shippingTaxTotal = 0;
    order.discountTotal = mapping.discount;
    order.discountTaxTotal = 0;
    order.feesTotal = 0;
    order.feesTaxTotal = 0;
    order.grandTotal = mapping.grandTotal;
    await order.save();

    const orderId = Number(order.id);
    await writeRows(orderId, mapping, trx);
    await writeAddresses(orderId, content.buyer, invoice.requiresAddress ? content.address : null, trx);
    return order;
}

/** Removes everything the builder writes for an order (row taxes and address extensions cascade). */
async function clearRows(orderId: number, trx: TransactionClientContract): Promise<void> {
    for (const model of [OrderLineItem, OrderCouponLine, OrderShippingLine, OrderTaxLine, OrderAddress]) {
        await model.query({ client: trx }).where("order_id", orderId).delete();
    }
}

async function writeRows(orderId: number, mapping: OrderMapping, trx: TransactionClientContract): Promise<void> {
    const options = { client: trx };
    const items = await OrderLineItem.createMany(
        mapping.lines.map(({ tax: _tax, ...line }) => ({
            ...line,
            orderId,
            subtotalTax: 0,
            totalTax: 0,
            taxClassIdSnapshot: null,
        })),
        options,
    );
    const taxes = items.flatMap((item, index) => {
        const taxAmount = mapping.lines[index]!.tax;
        return taxAmount > 0 ? [{ lineItemId: item.id, taxRateId: null, taxAmount, shippingTaxAmount: 0 }] : [];
    });
    if (taxes.length > 0) await OrderLineItemTax.createMany(taxes, options);
    if (mapping.discount > 0) {
        await OrderCouponLine.create(
            {
                orderId,
                kind: MANUAL_DISCOUNT_LINE_KIND,
                couponId: null,
                codeSnapshot: DOCUMENT_DISCOUNT_LABEL,
                label: DOCUMENT_DISCOUNT_LABEL,
                discount: mapping.discount,
                discountTax: 0,
            },
            options,
        );
    }
    if (mapping.shipping) {
        await OrderShippingLine.create(
            {
                orderId,
                methodCodeSnapshot: mapping.shipping.methodCode,
                titleSnapshot: mapping.shipping.title,
                total: mapping.shipping.total,
                totalTax: 0,
                attributes: {},
            },
            options,
        );
    }
    if (mapping.taxLines.length > 0) {
        await OrderTaxLine.createMany(
            mapping.taxLines.map((line) => ({
                orderId,
                taxRateIdSnapshot: null,
                rateCodeSnapshot: line.code,
                labelSnapshot: line.label,
                ratePercentSnapshot: line.percent,
                compoundSnapshot: false,
                taxTotal: line.total,
                shippingTaxTotal: 0,
            })),
            options,
        );
    }
}

/** The one recipient name of a document as the order's two name fields: the first word, then the rest. */
function splitName(name: string): { firstName: string; lastName: string } {
    const [first = "", ...rest] = name.trim().split(/\s+/);
    return { firstName: clip(first, 80), lastName: clip(rest.join(" "), 80) };
}

/** Only well-formed legal ids fit the fixed-width extension columns. */
function matching(value: string | null | undefined, pattern: RegExp): string | null {
    return value && pattern.test(value) ? value : null;
}

/**
 * The buyer as the billing address (with their legal ids, at the delivery address when there is one),
 * and the delivery address itself. An order address needs a street and a city; the billing address of a
 * sale with no delivery keeps them blank.
 */
async function writeAddresses(
    orderId: number,
    buyer: SalesInvoiceBuyer,
    address: SalesInvoiceAddress | null,
    trx: TransactionClientContract,
): Promise<void> {
    const place = (source: SalesInvoiceAddress | null) => ({
        addressLine1: clip(source?.address_line_1 ?? "", 255),
        addressLine2: source?.address_line_2 ? clip(source.address_line_2, 255) : null,
        city: clip(source?.city ?? "", 120),
        regionId: source?.region_id ?? null,
        regionText: source?.region_text ?? null,
        plaque: source?.plaque ?? null,
        unit: source?.unit ?? null,
        country: source?.country ?? "IR",
        attributes: {},
    });
    const company = buyer.kind === "company" ? (buyer.company_name ?? null) : null;
    const billing = await OrderAddress.create(
        {
            ...place(address),
            orderId,
            kind: "billing",
            firstName: clip(buyer.first_name ?? "", 80),
            lastName: clip(buyer.last_name ?? "", 80),
            company: company === null ? null : clip(company, 200),
            postcode: address ? address.postcode : (buyer.postal_code ?? null),
            phone: buyer.phone ?? null,
        },
        { client: trx },
    );
    const legal = {
        nationalId: buyer.kind === "company" ? null : matching(buyer.national_code, /^\d{10}$/),
        corporateNationalId: buyer.kind === "company" ? matching(buyer.company_national_id, /^\d{11}$/) : null,
        economicCode: buyer.kind === "company" ? matching(buyer.economic_code, /^\d{1,20}$/) : null,
        legalCompanyNameFa: company === null ? null : clip(company, 200),
    };
    if (Object.values(legal).some((value) => value !== null)) {
        await OrderAddressIranExtension.create({ orderAddressId: billing.id, ...legal, attributes: {} }, { client: trx });
    }
    if (address) {
        await OrderAddress.create(
            {
                ...place(address),
                ...splitName(address.recipient_name),
                orderId,
                kind: "shipping",
                company: null,
                postcode: address.postcode,
                phone: address.recipient_phone ?? buyer.phone ?? null,
            },
            { client: trx },
        );
    }
}
