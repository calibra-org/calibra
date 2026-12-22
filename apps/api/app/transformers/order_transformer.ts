import { BaseTransformer } from "@adonisjs/core/transformers";
import { DateTime } from "luxon";

import { resolveOrderPaymentStatus } from "#enums/order_payment_status";
import type Customer from "#models/customer";
import type Order from "#models/order";
import type OrderAddress from "#models/order_address";
import type OrderCouponLine from "#models/order_coupon_line";
import type OrderFeeLine from "#models/order_fee_line";
import type OrderLineItem from "#models/order_line_item";
import type OrderMeta from "#models/order_meta";
import type OrderShippingLine from "#models/order_shipping_line";
import type OrderStatusHistory from "#models/order_status_history";
import type OrderTaxLine from "#models/order_tax_line";
import type ProductImage from "#models/product_image";
import type Region from "#models/region";
import type User from "#models/user";
import type { SalesInvoiceOrderRef } from "#services/admin_order_loader";
import { pickVariantUrl } from "#services/media_variants";
import { snapshotVariantTerms, type VariantTerm, variantLabel } from "#services/order_variant_terms";
import { isSampleOrder } from "#services/samples/sample_kinds";
import { actorPayload } from "#transformers/actor";
import { toStorefrontRegion } from "#transformers/storefront_checkout_transformer";

/**
 * Window after which a terminal order (refunded/cancelled/failed/completed) automatically locks
 * for accidental edits. Operators can still unlock via the explicit "Edit anyway" affordance.
 */
const AUTO_LOCK_DAYS = 30;
const AUTO_LOCK_TERMINAL_STATUSES = new Set(["refunded", "cancelled", "failed"]);

/**
 * Owns the `/api/v1/.../orders/*` response shape. Sensitive columns (`idempotency_key`,
 * `cart_hash`) are simply not picked, so they cannot leak even if a controller accidentally hands
 * over the full Lucid model. `forList` strips the line-level detail; `forDetail` (default) renders
 * the full envelope; `forAdmin` adds the audit + customer ip/ua.
 */
export default class OrderTransformer extends BaseTransformer<Order> {
    toObject() {
        return this.forDetail();
    }

    forList() {
        const order = this.resource;
        const lineItems = (order as Order & { lineItems?: OrderLineItem[] }).lineItems ?? [];
        const couponLines = (order as Order & { couponLines?: OrderCouponLine[] }).couponLines ?? [];
        const billing = (order as Order & { billingAddress?: OrderAddress | null }).billingAddress ?? null;
        const shipping = (order as Order & { shippingAddress?: OrderAddress | null }).shippingAddress ?? null;
        const customerName = addressName(billing) || addressName(shipping);
        const itemCount = lineItems.reduce((sum, line) => sum + (line.quantity ?? 0), 0);
        const refundedTotal = refundedTotalOf(order);
        return {
            id: Number(order.id),
            order_number: Number(order.orderNumber),
            status: order.status,
            currency: order.currency,
            currency_display: order.currencyDisplay,
            grand_total: Number(order.grandTotal),
            items_total: Number(order.itemsTotal),
            shipping_total: Number(order.shippingTotal),
            tax_total: Number(order.taxTotal),
            discount_total: Number(order.discountTotal),
            created_via: order.createdVia,
            is_sample: isSampleOrder(order),
            date_paid_at: order.datePaidAt?.toISO() ?? null,
            date_completed_at: order.dateCompletedAt?.toISO() ?? null,
            payment_status: resolveOrderPaymentStatus({
                status: order.status,
                datePaidAt: order.datePaidAt,
                paymentMethodCode: order.paymentMethodCodeSnapshot,
                grandTotal: Number(order.grandTotal),
                refundedTotal,
            }),
            refunded_total: refundedTotal,
            created_at: order.createdAt?.toISO() ?? null,
            updated_at: order.updatedAt?.toISO() ?? null,
            customer_id: order.customerId === null ? null : Number(order.customerId),
            customer_name: customerName,
            billing_email: order.billingEmail,
            payment_method_title: order.paymentMethodTitleSnapshot ?? null,
            payment_method_code: order.paymentMethodCodeSnapshot ?? null,
            item_count: itemCount,
            coupon_codes: couponLines.map((row) => row.codeSnapshot ?? "").filter((code) => code.length > 0),
            risk_flags: this.computeRiskFlags(order),
            delivery_slot: serializeOrderDeliverySlot(order),
        };
    }

    /**
     * Storefront account order card: {@link forList} plus a preview of the items (name, quantity
     * and thumbnail — the caller preloads `lineItems.product.images.media` / `lineItems.variation.image`)
     * and the shipment tracking, so the list renders Digikala-style cards without a detail fetch.
     */
    forAccountList() {
        const order = this.resource;
        const lineItems = (order as Order & { lineItems?: OrderLineItem[] }).lineItems ?? [];
        return {
            ...this.forList(),
            items_preview: lineItems.slice(0, 6).map((line) => ({
                id: Number(line.id),
                name: line.nameSnapshot,
                quantity: line.quantity,
                image_url: lineImageUrl(line),
            })),
            shipping_info: shippingInfoOf(order),
        };
    }

    /**
     * Admin orders-list row: {@link forList} plus who placed the order. `is_guest` is true only for
     * a real guest checkout (`customer_id IS NULL`); a linked shopper with no name on file is still
     * a customer, and `customer` carries the contact the admin falls back to (the phone of an OTP
     * shopper lives on the auth user). `billing_phone` and the ship-to locality feed the list cells;
     * `shipping_province` needs the addresses' `region.translations` preloaded (else `null`).
     */
    forAdminList(locale = "fa") {
        const order = this.resource;
        const billing = (order as Order & { billingAddress?: OrderAddress | null }).billingAddress ?? null;
        const shipping = (order as Order & { shippingAddress?: OrderAddress | null }).shippingAddress ?? null;
        const shipTo = shipping ?? billing;
        return {
            ...this.forList(),
            ...this.customerSummary(),
            billing_phone: nonEmpty(billing?.phone) ?? nonEmpty(shipping?.phone),
            shipping_city: nonEmpty(shipTo?.city),
            shipping_country: nonEmpty(shipTo?.country),
            shipping_province: shipToProvince(shipTo, locale),
        };
    }

    /**
     * `is_guest` + the linked customer's identity. `customer` is `null` for guests and whenever the
     * caller did not preload the relation; its `phone` / `email` prefer the customer row and fall
     * back to the linked auth user.
     */
    private customerSummary() {
        const order = this.resource;
        const customer = (order as Order & { customer?: Customer | null }).customer ?? null;
        const user = customer?.user ?? null;
        return {
            is_guest: order.customerId === null,
            customer:
                customer === null
                    ? null
                    : {
                          id: Number(customer.id),
                          first_name: customer.firstName ?? "",
                          last_name: customer.lastName ?? "",
                          phone: nonEmpty(customer.phone) ?? nonEmpty(user?.phone),
                          email: nonEmpty(user?.email as string | null | undefined),
                          has_account: customer.userId !== null,
                      },
        };
    }

    /**
     * Cheap heuristic risk badges surfaced in the admin row. Intentionally conservative — anything
     * needing per-customer history or cross-order aggregation should move to a `RiskService` once
     * the surface grows. Today: "high_value" for orders in the top spend band; "shipping_mismatch"
     * when billing + shipping countries diverge; "failed_payment" when the status itself is failed.
     */
    private computeRiskFlags(order: Order): string[] {
        const flags: string[] = [];
        if (order.status === "failed") flags.push("failed_payment");
        const billing = (order as Order & { billingAddress?: OrderAddress | null }).billingAddress ?? null;
        const shipping = (order as Order & { shippingAddress?: OrderAddress | null }).shippingAddress ?? null;
        if (
            billing !== null &&
            shipping !== null &&
            typeof billing.country === "string" &&
            typeof shipping.country === "string" &&
            billing.country.toUpperCase() !== shipping.country.toUpperCase()
        ) {
            flags.push("shipping_mismatch");
        }
        if (Number(order.grandTotal) >= 100_000_000) flags.push("high_value");
        return flags;
    }

    forDetail() {
        const order = this.resource;
        const billing = (order as Order & { billingAddress?: OrderAddress | null }).billingAddress ?? null;
        const shipping = (order as Order & { shippingAddress?: OrderAddress | null }).shippingAddress ?? null;
        const lineItems = (order as Order & { lineItems?: OrderLineItem[] }).lineItems ?? [];
        const shippingLines = (order as Order & { shippingLines?: OrderShippingLine[] }).shippingLines ?? [];
        const taxLines = (order as Order & { taxLines?: OrderTaxLine[] }).taxLines ?? [];
        const history = (order as Order & { statusHistory?: OrderStatusHistory[] }).statusHistory ?? [];
        const couponLines = (order as Order & { couponLines?: OrderCouponLine[] }).couponLines ?? [];
        const feeLines = (order as Order & { feeLines?: OrderFeeLine[] }).feeLines ?? [];

        return {
            ...this.forList(),
            order_key: order.orderKey,
            customer_id: order.customerId === null ? null : Number(order.customerId),
            billing_email: order.billingEmail,
            customer_note: order.customerNote,
            payment: {
                gateway_id: order.paymentGatewayIdSnapshot === null ? null : Number(order.paymentGatewayIdSnapshot),
                method_code: order.paymentMethodCodeSnapshot ?? null,
                method_title: order.paymentMethodTitleSnapshot ?? null,
                transaction_id: order.transactionId ?? null,
            },
            totals: {
                items_total: Number(order.itemsTotal),
                items_tax_total: Number(order.itemsTaxTotal),
                shipping_total: Number(order.shippingTotal),
                shipping_tax_total: Number(order.shippingTaxTotal),
                fees_total: Number(order.feesTotal),
                fees_tax_total: Number(order.feesTaxTotal),
                discount_total: Number(order.discountTotal),
                discount_tax_total: Number(order.discountTaxTotal),
                tax_total: Number(order.taxTotal),
                grand_total: Number(order.grandTotal),
            },
            prices_include_tax: order.pricesIncludeTax,
            line_items: lineItems.map((line) => this.serializeLine(line)),
            shipping_lines: shippingLines.map((line) => this.serializeShipping(line)),
            fee_lines: feeLines.map((fee) => this.serializeFee(fee)),
            coupon_lines: couponLines.map((line) => ({
                id: Number(line.id),
                code: line.codeSnapshot ?? "",
                discount: Number(line.discount ?? 0),
            })),
            tax_lines: taxLines.map((line) => this.serializeTaxLine(line)),
            billing_address: billing ? this.serializeAddress(billing) : null,
            shipping_address: shipping ? this.serializeAddress(shipping) : null,
            status_history: history.map((row) => this.serializeHistory(row)),
            shipping_info: shippingInfoOf(order),
        };
    }

    forAdmin() {
        const order = this.resource;
        const metaRows = (order as Order & { meta?: OrderMeta[] }).meta ?? [];
        const metaVisible: Record<string, string> = {};
        const metaHidden: Record<string, string> = {};
        const meta: Record<string, string> = {};
        for (const row of metaRows) {
            const key = row.key;
            const value = row.value ?? "";
            meta[key] = value;
            if (key.startsWith("_")) metaHidden[key] = value;
            else metaVisible[key] = value;
        }
        const detail = this.forDetail();
        const history = (order as Order & { statusHistory?: OrderStatusHistory[] }).statusHistory ?? [];
        const historyById = new Map(history.map((row) => [Number(row.id), row]));
        return {
            ...detail,
            /** Each history row with who made the change (`docs/detail-pages.md` §3.6 (5)); admin-only. */
            status_history: detail.status_history.map((row) => {
                const source = historyById.get(row.id);
                const user = (source?.$preloaded as { changedByUser?: User | null } | undefined)?.changedByUser ?? null;
                return { ...row, actor: actorPayload(source?.changedByUserId ?? null, user) };
            }),
            manual_payment: manualPaymentOf(order),
            ...this.customerSummary(),
            ip_address: order.ipAddress,
            user_agent: order.userAgent,
            cart_hash: null,
            source: this.resolveSource(order.createdVia),
            /** The document this order was paid through (`docs/invoices.md` §5.1), set by `loadAdminOrder`. */
            sales_invoice: (order.$extras.salesInvoice as SalesInvoiceOrderRef | null | undefined) ?? null,
            referrer: (order.attributes as Record<string, unknown>)?.referrer ?? null,
            is_locked: this.computeLocked(order),
            unlock_override: Boolean((order.attributes as Record<string, unknown>)?.unlock_override),
            meta,
            meta_visible: metaVisible,
            meta_hidden: metaHidden,
        };
    }

    /**
     * Maps the raw `created_via` column to the narrower enum the admin sidebar Source card
     * understands. Unknown values fall through to `null` so the UI can render its "unknown" state
     * rather than echo a junk value.
     */
    private resolveSource(createdVia: string | null | undefined): string | null {
        if (typeof createdVia !== "string" || createdVia.length === 0) return null;
        const KNOWN = ["web", "admin", "api", "import", "checkout-block", "checkout", "sales_invoice", "sample"];
        return KNOWN.includes(createdVia) ? createdVia : null;
    }

    /**
     * Compute the lock flag. An explicit admin override on `attributes.unlock_override` wins; the
     * automatic rule otherwise kicks in for terminal statuses past the {@link AUTO_LOCK_DAYS}
     * grace window. The frontend uses this flag to decide whether to render the warning banner +
     * the "Edit anyway" affordance.
     */
    private computeLocked(order: Order): boolean {
        const attrs = (order.attributes as Record<string, unknown>) ?? {};
        if (attrs.unlock_override === true) return false;
        if (!AUTO_LOCK_TERMINAL_STATUSES.has(order.status)) return false;
        const anchor = order.dateCompletedAt ?? order.updatedAt ?? null;
        if (!anchor) return false;
        const diffDays = DateTime.utc().diff(anchor, "days").days;
        return diffDays >= AUTO_LOCK_DAYS;
    }

    private serializeLine(line: OrderLineItem) {
        return {
            id: Number(line.id),
            product_id: line.productId === null ? null : Number(line.productId),
            variation_id: line.variationId === null ? null : Number(line.variationId),
            name: line.nameSnapshot,
            sku: line.skuSnapshot,
            quantity: line.quantity,
            price: Number(line.priceSnapshot),
            subtotal: Number(line.subtotal),
            subtotal_tax: Number(line.subtotalTax),
            total: Number(line.total),
            total_tax: Number(line.totalTax),
            tax_class_id: line.taxClassIdSnapshot === null ? null : Number(line.taxClassIdSnapshot),
            attributes_snapshot: (line.attributesSnapshot as Record<string, unknown>) ?? {},
            /** «مشکی / ۱۲۸GB»: the snapshot's terms, else (older orders) the variation's current ones; `null` for simple products. */
            variant_label: variantLabel(
                snapshotVariantTerms(line.attributesSnapshot) ?? ((line.$extras.variantTerms ?? null) as VariantTerm[] | null),
            ),
            image_url: lineImageUrl(line),
        };
    }

    private serializeShipping(line: OrderShippingLine) {
        return {
            id: Number(line.id),
            method_code: line.methodCodeSnapshot,
            title: line.titleSnapshot,
            total: Number(line.total),
            total_tax: Number(line.totalTax),
        };
    }

    private serializeFee(line: OrderFeeLine) {
        return {
            id: Number(line.id),
            name: line.nameSnapshot,
            total: Number(line.total),
            total_tax: Number(line.totalTax),
            taxable: Boolean(line.taxable),
            tax_class_id: line.taxClassIdSnapshot === null ? null : Number(line.taxClassIdSnapshot),
        };
    }

    private serializeTaxLine(line: OrderTaxLine) {
        return {
            id: Number(line.id),
            rate_code: line.rateCodeSnapshot,
            label: line.labelSnapshot,
            rate_percent: Number(line.ratePercentSnapshot),
            compound: line.compoundSnapshot,
            tax_total: Number(line.taxTotal),
            shipping_tax_total: Number(line.shippingTaxTotal),
        };
    }

    private serializeAddress(address: OrderAddress) {
        const attrs = (address.attributes as Record<string, unknown>) ?? {};
        return {
            kind: address.kind,
            first_name: address.firstName,
            last_name: address.lastName,
            company: address.company,
            address_line_1: address.addressLine1,
            address_line_2: address.addressLine2,
            city: address.city,
            region_id: address.regionId === null ? null : Number(address.regionId),
            region_text: address.regionText,
            postcode: address.postcode,
            plaque: address.plaque ?? null,
            unit: address.unit ?? null,
            country: address.country,
            phone: address.phone,
            email: address.email,
            national_id: typeof attrs.national_id === "string" ? attrs.national_id : null,
        };
    }

    private serializeHistory(row: OrderStatusHistory) {
        return {
            id: Number(row.id),
            from_status: row.fromStatus,
            to_status: row.toStatus,
            changed_by_user_id: row.changedByUserId === null ? null : Number(row.changedByUserId),
            reason: row.reason,
            occurred_at: row.occurredAt?.toISO() ?? null,
        };
    }
}

/**
 * Sum of the order's refunds: the `refunded_total` aggregate loaded by `withRefundedTotal` /
 * `loadRefundedTotal` (`#services/order_refunded_total`). Surfaces that never load it (checkout,
 * where no refund can exist yet) read 0.
 */
export function refundedTotalOf(order: Order): number {
    const raw = (order.$extras as Record<string, unknown> | undefined)?.refunded_total;
    const value = Number(raw ?? 0);
    return Number.isFinite(value) ? value : 0;
}

/** `First Last` from an address snapshot, or `""` when it carries no name. */
function addressName(address: OrderAddress | null): string {
    if (address === null) return "";
    return `${address.firstName ?? ""} ${address.lastName ?? ""}`.trim();
}

/** The trimmed value, or `null` for a missing / blank string. */
function nonEmpty(value: string | null | undefined): string | null {
    return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

/**
 * Thumbnail for an order line: the variation's own image, else the product's first gallery image.
 * Only resolves when the caller preloaded `product.images.media` / `variation.image` (the admin
 * loader does); everywhere else the line has no image.
 */
/** Shipment tracking the admin "mark shipped" action stored on `orders.attributes.shipping`. */
/**
 * The offline payment the shop confirmed by hand (`POST mark-paid` with a `reference` / `paid_at`):
 * the bank reference and when the money arrived. `null` when none was recorded.
 */
function manualPaymentOf(order: Order) {
    const manual = (order.attributes as Record<string, unknown>)?.manual_payment as
        | { reference?: string | null; paid_at?: string | null; recorded_at?: string | null }
        | undefined;
    if (!manual) return null;
    return {
        reference: manual.reference ?? null,
        paid_at: manual.paid_at ?? null,
        recorded_at: manual.recorded_at ?? null,
    };
}

function shippingInfoOf(order: Order) {
    const shipping = (order.attributes as Record<string, unknown>)?.shipping as
        | { tracking_number?: string | null; tracking_url?: string | null; carrier?: string | null; shipped_at?: string | null }
        | undefined;
    if (!shipping) return null;
    return {
        tracking_number: shipping.tracking_number ?? null,
        tracking_url: shipping.tracking_url ?? null,
        carrier: shipping.carrier ?? null,
        shipped_at: shipping.shipped_at ?? null,
    };
}

export function lineImageUrl(line: OrderLineItem): string | null {
    const preloaded = line.$preloaded as {
        variation?: { $preloaded: { image?: Parameters<typeof pickVariantUrl>[0] } } | null;
        product?: { images?: ProductImage[] } | null;
    };
    const fromVariation = pickVariantUrl(preloaded.variation?.$preloaded.image ?? null, "thumbnail");
    if (fromVariation !== null) return fromVariation;
    const images = (preloaded.product?.images ?? []).slice().sort((a, b) => a.position - b.position);
    return pickVariantUrl(images[0]?.media, "thumbnail");
}

/**
 * The delivery time slot the shopper booked (Tehran calendar date + wall-clock window, snapshotted
 * at checkout with its surcharge), or `null` when the order's shipping method had no time slots.
 */
function serializeOrderDeliverySlot(order: Order) {
    const date = order.deliverySlotDate?.toISODate() ?? null;
    if (date === null || !order.deliverySlotStartsAt || !order.deliverySlotEndsAt) return null;
    return {
        date,
        window_id: order.deliverySlotWindowId === null ? null : Number(order.deliverySlotWindowId),
        starts_at: order.deliverySlotStartsAt,
        ends_at: order.deliverySlotEndsAt,
        surcharge: Number(order.deliverySlotSurcharge ?? 0),
    };
}

/** The ship-to address's province in `locale`, when its region was preloaded. */
function shipToProvince(address: OrderAddress | null, locale: string) {
    if (address === null || address.regionId === null) return null;
    const region = (address as OrderAddress & { region?: Region | null }).region ?? null;
    return region ? toStorefrontRegion(region, locale) : null;
}
