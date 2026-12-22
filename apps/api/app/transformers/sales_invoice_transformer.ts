import { BaseTransformer } from "@adonisjs/core/transformers";

import { OrderStatus } from "#enums/order_status";
import type SalesInvoice from "#models/sales_invoice";
import type SalesInvoiceEvent from "#models/sales_invoice_event";
import type SalesInvoiceLine from "#models/sales_invoice_line";
import { snapshotVariantTerms } from "#services/order_variant_terms";
import type { addressWithRegion } from "#services/sales_invoices/address_region";
import { buyerSnapshot, storedComputation, totalsView } from "#services/sales_invoices/document_view";
import { displayState } from "#services/sales_invoices/invoice_rules";
import type { SalesInvoicePaymentState } from "#services/sales_invoices/payment_state";
import type { SalesInvoiceLastSms } from "#services/sales_invoices/sending";
import type { SmsLength } from "#services/sales_invoices/share_texts";
import type { SalesInvoiceWarning } from "#services/sales_invoices/warnings";

/** A member as the API names them (`{ id, name }`), from `ActorDirectory`. */
export interface SalesInvoiceActorRef {
    id: number;
    name: string | null;
}

/** What a list row needs beside the document. */
export interface SalesInvoiceListExtras {
    payment: SalesInvoicePaymentState;
    createdBy: SalesInvoiceActorRef | null;
    now: Date;
}

/** What the detail needs beside the document. */
export interface SalesInvoiceDetailExtras extends SalesInvoiceListExtras {
    lines: readonly SalesInvoiceLine[];
    warnings: readonly SalesInvoiceWarning[];
    /** The delivery address with its province by name. */
    address: Awaited<ReturnType<typeof addressWithRegion>>;
    /** The latest SMS of the document (recipient masked), from `message_deliveries`. */
    lastSms: SalesInvoiceLastSms | null;
    /** The link SMS as it would go out now, with a placeholder token (`null` once paid or cancelled). */
    smsPreview: ({ text: string; exact: boolean } & SmsLength) | null;
}

function iso(value: { toISO(): string | null } | null | undefined): string | null {
    return value ? value.toISO() : null;
}

function idOrNull(value: bigint | number | null | undefined): number | null {
    return value === null || value === undefined ? null : Number(value);
}

/** One stored row (`SalesInvoiceLine`). */
export function salesInvoiceLineView(line: SalesInvoiceLine) {
    return {
        id: Number(line.id),
        position: line.position,
        kind: line.kind,
        product_id: idOrNull(line.productId),
        variation_id: idOrNull(line.variationId),
        variation_id_snapshot: idOrNull(line.variationIdSnapshot),
        name: line.name,
        sku: line.sku,
        unit: line.unit,
        quantity_milli: Number(line.quantityMilli),
        unit_price: Number(line.unitPrice),
        discount: { kind: line.discountKind, value: Number(line.discountValue) },
        tax_rate_bp: line.taxRateBp,
        catalog_price: idOrNull(line.catalogPrice),
        note: line.note,
        variant_terms: snapshotVariantTerms(line.attributesSnapshot) ?? [],
        base: Number(line.base),
        line_discount: Number(line.lineDiscount),
        net: Number(line.net),
        invoice_discount_share: Number(line.invoiceDiscountShare),
        taxable: Number(line.taxable),
        tax: Number(line.tax),
        total: Number(line.total),
    };
}

/** One history event (`SalesInvoiceEvent`): the version snapshot stays out (read it per version). */
export function salesInvoiceEventView(event: SalesInvoiceEvent, actorName: string | null) {
    const { snapshot, ...payload } = (event.payload ?? {}) as Record<string, unknown>;
    return {
        id: Number(event.id),
        type: event.type,
        version: event.version,
        actor: {
            kind: event.actorKind,
            id: idOrNull(event.actorUserId),
            name: actorName,
        },
        payload,
        has_snapshot: snapshot !== undefined && snapshot !== null,
        occurred_at: iso(event.occurredAt),
    };
}

/**
 * Response shapes of the admin sales-invoice routes (`docs/invoices.md` §5.1): `forList`
 * (`SalesInvoiceSummary`) and `forDetail` (`SalesInvoice`). Numbers are raw (the client formats
 * «پیش‌فاکتور ۱۰۲۴»), money is integer Rial, and the link token never appears: `link` only says
 * whether one exists.
 */
export default class SalesInvoiceTransformer extends BaseTransformer<SalesInvoice> {
    private head(extras: SalesInvoiceListExtras) {
        const invoice = this.resource;
        const buyer = buyerSnapshot(invoice.buyer ?? {});
        return {
            id: Number(invoice.id),
            kind: invoice.kind,
            status: invoice.status,
            state: displayState(
                { status: invoice.status, expiresAt: invoice.expiresAt?.toJSDate() ?? null },
                extras.now,
                extras.payment.paying,
                extras.payment.settled,
            ),
            paying: extras.payment.paying,
            refunded: invoice.status === "paid" && extras.payment.order?.status === OrderStatus.Refunded,
            proforma_number: idOrNull(invoice.proformaNumber),
            invoice_number: idOrNull(invoice.invoiceNumber),
            version: invoice.version,
            customer_id: idOrNull(invoice.customerId),
            buyer: { first_name: buyer.first_name, last_name: buyer.last_name, phone: buyer.phone },
            grand_total: Number(invoice.grandTotal),
            currency: invoice.currency,
            currency_display: invoice.currencyDisplay,
            expires_at: iso(invoice.expiresAt),
            view: {
                count: invoice.viewCount,
                first_viewed_at: iso(invoice.firstViewedAt),
                last_viewed_at: iso(invoice.lastViewedAt),
            },
            created_via: invoice.createdVia,
            created_by: extras.createdBy,
            sent_at: iso(invoice.sentAt),
            paid_at: iso(invoice.paidAt),
            cancelled_at: iso(invoice.cancelledAt),
            created_at: iso(invoice.createdAt),
            updated_at: iso(invoice.updatedAt),
        };
    }

    toObject() {
        return this.head({
            payment: { paying: false, settled: false, order: null, payment: null, attempt: null },
            createdBy: null,
            now: new Date(),
        });
    }

    /** A row of `GET /admin/sales-invoices` (`SalesInvoiceSummary`). */
    forList(extras: SalesInvoiceListExtras) {
        return this.head(extras);
    }

    /** `GET /admin/sales-invoices/{id}` and every write's answer (`SalesInvoice`). */
    forDetail(extras: SalesInvoiceDetailExtras) {
        const invoice = this.resource;
        return {
            ...this.head(extras),
            buyer: buyerSnapshot(invoice.buyer ?? {}),
            client_ref: invoice.clientRef,
            customer_created_here: invoice.customerCreatedHere,
            address: extras.address,
            requires_address: invoice.requiresAddress,
            tax_enabled: invoice.taxEnabled,
            prices_include_tax: invoice.pricesIncludeTax,
            discount: { kind: invoice.discountKind, value: Number(invoice.discountValue) },
            shipping: {
                mode: invoice.shippingMode,
                method_code: invoice.shippingMethodCode,
                title: invoice.shippingTitle,
                amount: Number(invoice.shippingAmount),
            },
            totals: totalsView(storedComputation(invoice, extras.lines)),
            lines: extras.lines.map(salesInvoiceLineView),
            notes_customer: invoice.notesCustomer,
            notes_internal: invoice.notesInternal,
            validity_hours: invoice.validityHours,
            window_started_at: iso(invoice.windowStartedAt),
            reminder_enabled: invoice.reminderEnabled,
            reminder_sent_at: iso(invoice.reminderSentAt),
            sms_recipient: invoice.smsRecipient,
            link: {
                minted: invoice.tokenHash !== null,
                expires_at: iso(invoice.expiresAt),
                rotatable: invoice.status === "open" && !extras.payment.settled,
            },
            warnings: extras.warnings,
            order: extras.payment.order,
            payment: extras.payment.payment,
            last_sent_at: iso(invoice.lastSentAt),
            cancel_reason: invoice.cancelReason,
            last_sms: extras.lastSms,
            sms_preview: extras.smsPreview,
        };
    }
}
