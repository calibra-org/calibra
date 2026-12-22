import { DateTime } from "luxon";

import { OrderPaymentStatus, resolveOrderPaymentStatus } from "#enums/order_payment_status";
import { OrderStatus } from "#enums/order_status";
import type Order from "#models/order";
import type OrderAddress from "#models/order_address";
import type OrderLineItem from "#models/order_line_item";
import { snapshotVariantTerms, type VariantTerm } from "#services/order_variant_terms";
import type { PrintedOrderFacts, SalesInvoiceDocumentView } from "#services/sales_invoices/document_view";
import type { SalesInvoiceSeller } from "#services/sales_invoices/invoice_settings";
import { persianDigits } from "#services/sales_invoices/share_texts";
import { addressText, money } from "#services/sales_invoices/templates/parts";
import { pickTranslation } from "#transformers/i18n_helpers";
import { refundedTotalOf } from "#transformers/order_transformer";

/**
 * A shop order as a printed document. The invoice reuses the sales-invoice layouts, so an order maps
 * onto their view; what only an order has (payment method, fees, refunds) rides in `view.order`. An
 * order keeps its discount and most of its tax on the order and not on the rows, so they print as rows
 * of the totals and are never spread over the lines.
 */

type DocumentAddress = NonNullable<SalesInvoiceDocumentView["address"]>;
type State = Pick<PrintedOrderFacts, "state" | "amountLabel"> & { mark: SalesInvoiceDocumentView["mark"] };

const DUE = "مبلغ قابل پرداخت";
const TOTAL = "مبلغ کل";

/** How each payment state is printed. */
const PAYMENT: Record<OrderPaymentStatus, State> = {
    paid: { mark: "paid", state: { label: "پرداخت شد", tone: "success" }, amountLabel: "مبلغ پرداخت‌شده" },
    awaiting_payment: { mark: "open", state: { label: "در انتظار پرداخت", tone: "accent" }, amountLabel: DUE },
    awaiting_collection: { mark: "open", state: { label: "پرداخت در محل", tone: "accent" }, amountLabel: DUE },
    awaiting_transfer: { mark: "open", state: { label: "در انتظار واریز", tone: "accent" }, amountLabel: DUE },
    failed: { mark: "open", state: { label: "پرداخت ناموفق", tone: "danger" }, amountLabel: TOTAL },
    cancelled: { mark: "cancelled", state: { label: "لغو شده", tone: "danger" }, amountLabel: TOTAL },
    refunded: { mark: "open", state: { label: "وجه بازگردانده شد", tone: "neutral" }, amountLabel: TOTAL },
    partially_refunded: {
        mark: "open",
        state: { label: "بخشی از وجه بازگردانده شد", tone: "warning" },
        amountLabel: TOTAL,
    },
};

function paymentStatusOf(order: Order): OrderPaymentStatus {
    return resolveOrderPaymentStatus({
        status: order.status,
        datePaidAt: order.datePaidAt,
        paymentMethodCode: order.paymentMethodCodeSnapshot,
        grandTotal: Number(order.grandTotal),
        refundedTotal: refundedTotalOf(order),
    });
}

function stateOf(order: Order): State {
    const payment = PAYMENT[paymentStatusOf(order)];
    if (order.status === OrderStatus.Cancelled) return { ...payment, mark: "cancelled" };
    if (order.status === OrderStatus.Draft)
        return { mark: "draft", state: { label: "پیش‌نویس", tone: "neutral" }, amountLabel: TOTAL };
    return payment;
}

/** The title the shopper saw; a snapshot that only repeats the gateway's code is put in words. */
function paymentMethodOf(order: Order): string | null {
    const code = order.paymentMethodCodeSnapshot ?? null;
    const title = order.paymentMethodTitleSnapshot?.trim() || null;
    if (title !== null && title !== code) return title;
    if (code === null) return null;
    if (code === "cod") return "پرداخت در محل";
    return code === "bank_transfer" ? "انتقال بانکی" : "پرداخت آنلاین";
}

export function shippingMethodOf(order: Order): string | null {
    const titles = (order.shippingLines ?? []).map((line) => line.titleSnapshot?.trim()).filter(Boolean);
    return titles.length === 0 ? null : titles.join("، ");
}

/** What the courier collects at the door, or `null` when nothing is due there. */
export function collectOnDelivery(order: Order): string | null {
    if (paymentStatusOf(order) !== OrderPaymentStatus.AwaitingCollection) return null;
    const currency = order.currencyDisplay === "IRR" ? "ریال" : "تومان";
    return `${money(Number(order.grandTotal), order.currencyDisplay)} ${currency}`;
}

/** «چهارشنبه ۲ دی، ساعت ۰۹:۰۰ تا ۱۳:۰۰». */
export function deliverySlotOf(order: Order): string | null {
    const date = order.deliverySlotDate?.toISODate() ?? null;
    if (date === null || !order.deliverySlotStartsAt || !order.deliverySlotEndsAt) return null;
    const day = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
        weekday: "long",
        day: "numeric",
        month: "long",
        timeZone: "UTC",
    }).format(DateTime.fromISO(date, { zone: "utc" }).toJSDate());
    const time = (value: string) => persianDigits(value.slice(0, 5));
    return `${day}، ساعت ${time(order.deliverySlotStartsAt)} تا ${time(order.deliverySlotEndsAt)}`;
}

export function documentAddress(address: OrderAddress | null | undefined): DocumentAddress | null {
    if (!address) return null;
    const region = address.region ? (pickTranslation(address.region.translations, "fa")?.name ?? null) : null;
    return {
        recipient_name: [address.firstName, address.lastName].filter(Boolean).join(" "),
        recipient_phone: address.phone,
        country: address.country,
        region_id: address.regionId === null ? null : Number(address.regionId),
        region_text: address.regionText,
        region: region ?? address.regionText,
        city: address.city,
        address_line_1: address.addressLine1,
        address_line_2: address.addressLine2,
        postcode: address.postcode,
        plaque: address.plaque ?? null,
        unit: address.unit ?? null,
        source: "customer",
    };
}

function textOf(value: unknown): string | null {
    return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function buyerOf(order: Order): SalesInvoiceDocumentView["buyer"] {
    const contact = order.billingAddress ?? order.shippingAddress ?? null;
    const legal = contact?.iranExtension ?? null;
    const customer = order.customer ?? null;
    const company = textOf(legal?.legalCompanyNameFa) ?? textOf(contact?.company);
    const attributes = (contact?.attributes ?? {}) as Record<string, unknown>;
    return {
        kind: company === null ? "person" : "company",
        first_name: textOf(contact?.firstName) ?? textOf(customer?.firstName),
        last_name: textOf(contact?.lastName) ?? textOf(customer?.lastName),
        phone: textOf(contact?.phone) ?? textOf(customer?.phone) ?? textOf(customer?.user?.phone),
        company_name: company,
        national_code: textOf(legal?.nationalId) ?? textOf(attributes.national_id) ?? textOf(customer?.iranProfile?.nationalId),
        company_national_id: textOf(legal?.corporateNationalId),
        economic_code: textOf(legal?.economicCode),
        registration_number: null,
        postal_code: textOf(contact?.postcode),
    };
}

export function lineTerms(line: OrderLineItem): VariantTerm[] {
    return snapshotVariantTerms(line.attributesSnapshot) ?? (line.$extras.variantTerms as VariantTerm[] | null | undefined) ?? [];
}

function lineOf(line: OrderLineItem, position: number): SalesInvoiceDocumentView["lines"][number] {
    const base = Number(line.subtotal);
    const net = Number(line.total);
    const tax = Number(line.totalTax);
    const discount = Math.max(0, base - net);
    return {
        position,
        kind: line.productId === null ? "custom" : "product",
        product_id: line.productId === null ? null : Number(line.productId),
        variation_id: line.variationId === null ? null : Number(line.variationId),
        name: line.nameSnapshot,
        sku: line.skuSnapshot,
        unit: null,
        quantity_milli: line.quantity * 1000,
        unit_price: Number(line.priceSnapshot),
        discount: { kind: discount > 0 ? "fixed" : "none", value: discount },
        tax_rate_bp: 0,
        note: null,
        variant_terms: lineTerms(line),
        base,
        line_discount: discount,
        net,
        invoice_discount_share: 0,
        taxable: net,
        tax,
        total: net + tax,
    };
}

/** Whether the order's tax already sits inside its amounts, read from how the total adds up. */
function taxIncluded(order: Order): boolean {
    const beforeTax =
        Number(order.itemsTotal) + Number(order.shippingTotal) + Number(order.feesTotal) - Number(order.discountTotal);
    return Number(order.taxTotal) > 0 && beforeTax === Number(order.grandTotal);
}

/** The invoice of an order. The caller preloaded what `loadPrintedOrder` loads. */
export function orderInvoiceView(order: Order, seller: SalesInvoiceSeller, shopName: string): SalesInvoiceDocumentView {
    const { mark, state, amountLabel } = stateOf(order);
    const billing = documentAddress(order.billingAddress);
    const delivery = documentAddress(order.shippingAddress);
    const billingText = billing === null ? "" : addressText(billing);
    const codes = (order.couponLines ?? []).map((line) => line.codeSnapshot?.trim()).filter(Boolean);
    const collect = collectOnDelivery(order);
    return {
        kind: "invoice",
        number: Number(order.orderNumber),
        proformaNumber: null,
        mark,
        version: 1,
        issuedAt: order.createdAt?.toJSDate() ?? null,
        expiresAt: null,
        paidAt: order.datePaidAt?.toJSDate() ?? null,
        currencyDisplay: order.currencyDisplay,
        seller: { ...seller, name: seller.name ?? shopName },
        buyer: buyerOf(order),
        address: delivery ?? billing,
        lines: (order.lineItems ?? []).map(lineOf),
        shippingTitle: shippingMethodOf(order),
        taxEnabled: Number(order.taxTotal) > 0,
        pricesIncludeTax: taxIncluded(order),
        notesCustomer: null,
        totals: {
            subtotal: Number(order.itemsTotal),
            line_discount_total: 0,
            discount_total: Number(order.discountTotal),
            tax_total: Number(order.taxTotal),
            shipping_total: Number(order.shippingTotal),
            grand_total: Number(order.grandTotal),
        },
        order: {
            state,
            amountLabel,
            paymentMethod: paymentMethodOf(order),
            billingAddress: delivery !== null && billingText !== "" && billingText !== addressText(delivery) ? billingText : null,
            discountCodes: codes.length === 0 ? null : codes.join("، "),
            fees: (order.feeLines ?? []).map((fee) => ({ label: fee.nameSnapshot, amount: Number(fee.total) })),
            refunded: refundedTotalOf(order),
            notice: collect === null ? null : `پرداخت در محل: ${collect} هنگام تحویل از مشتری دریافت می‌شود.`,
        },
    };
}
