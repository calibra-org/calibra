import { DateTime } from "luxon";

import { resolveOrderPaymentStatus } from "#enums/order_payment_status";
import type Order from "#models/order";
import type OrderAddress from "#models/order_address";
import { shopIdentity } from "#services/messaging/shop_urls";
import { loadTenantBranding } from "#services/storefront_branding_service";
import { refundedTotalOf } from "#transformers/order_transformer";

function address(row: OrderAddress | null | undefined) {
    if (!row) return null;
    return {
        first_name: row.firstName ?? null,
        last_name: row.lastName ?? null,
        company: row.company ?? null,
        phone: row.phone ?? null,
        email: row.email ?? null,
        country: row.country ?? null,
        region_id: row.regionId === null || row.regionId === undefined ? null : Number(row.regionId),
        region_text: row.regionText ?? null,
        city: row.city ?? null,
        address_line_1: row.addressLine1 ?? null,
        address_line_2: row.addressLine2 ?? null,
        postcode: row.postcode ?? null,
    };
}

/**
 * The printable invoice payload for `GET /account/orders/:id/invoice`. Amounts are the API's own
 * (minor units) — the storefront only formats them. Each line carries its net subtotal, discount,
 * tax and gross total so the invoice table needs no arithmetic beyond display.
 */
export default class OrderInvoiceTransformer {
    static async build(order: Order) {
        const shop = await shopIdentity(order.tenantId);
        const branding = await loadTenantBranding(shop.name);
        const customer = order.customer ?? null;
        const billing = order.billingAddress ?? null;
        const shipping = order.shippingAddress ?? null;
        const contact = billing ?? shipping;
        const refundedTotal = refundedTotalOf(order);
        const paymentStatus = resolveOrderPaymentStatus({
            status: order.status,
            datePaidAt: order.datePaidAt,
            paymentMethodCode: order.paymentMethodCodeSnapshot,
            grandTotal: Number(order.grandTotal),
            refundedTotal,
        });
        const buyerName =
            [contact?.firstName, contact?.lastName].filter(Boolean).join(" ") ||
            [customer?.firstName, customer?.lastName].filter(Boolean).join(" ") ||
            null;

        return {
            issued_at: DateTime.utc().toISO(),
            is_paid: order.datePaidAt !== null && order.datePaidAt !== undefined,
            shop: { name: branding.name, logo_url: branding.logoUrl },
            order: {
                id: Number(order.id),
                order_number: Number(order.orderNumber),
                status: order.status,
                payment_status: paymentStatus,
                payment_method_title: order.paymentMethodTitleSnapshot ?? null,
                transaction_id: order.transactionId ?? null,
                currency: order.currency,
                prices_include_tax: order.pricesIncludeTax,
                created_at: order.createdAt?.toISO() ?? null,
                date_paid_at: order.datePaidAt?.toISO() ?? null,
                date_completed_at: order.dateCompletedAt?.toISO() ?? null,
            },
            buyer: {
                name: buyerName,
                phone: contact?.phone ?? customer?.phone ?? customer?.user?.phone ?? null,
                email: order.billingEmail ?? contact?.email ?? null,
                national_id: customer?.iranProfile?.nationalId ?? null,
                billing_address: address(billing),
                shipping_address: address(shipping),
            },
            lines: order.lineItems.map((line) => {
                const subtotal = Number(line.subtotal);
                const total = Number(line.total);
                const tax = Number(line.totalTax);
                return {
                    id: Number(line.id),
                    name: line.nameSnapshot,
                    sku: line.skuSnapshot,
                    attributes: (line.attributesSnapshot as Record<string, unknown>) ?? {},
                    quantity: line.quantity,
                    unit_price: Number(line.priceSnapshot),
                    subtotal,
                    discount: Math.max(0, subtotal - total),
                    tax,
                    total: total + tax,
                };
            }),
            shipping_lines: (order.shippingLines ?? []).map((line) => ({
                title: line.titleSnapshot,
                total: Number(line.total) + Number(line.totalTax),
            })),
            fee_lines: (order.feeLines ?? []).map((fee) => ({
                name: fee.nameSnapshot ?? null,
                total: Number(fee.total) + Number(fee.totalTax),
            })),
            coupon_codes: (order.couponLines ?? []).map((c) => c.codeSnapshot ?? "").filter((code) => code.length > 0),
            totals: {
                items_total: Number(order.itemsTotal),
                items_tax_total: Number(order.itemsTaxTotal),
                shipping_total: Number(order.shippingTotal),
                shipping_tax_total: Number(order.shippingTaxTotal),
                fees_total: Number(order.feesTotal),
                fees_tax_total: Number(order.feesTaxTotal),
                discount_total: Number(order.discountTotal),
                tax_total: Number(order.taxTotal),
                grand_total: Number(order.grandTotal),
                refunded_total: refundedTotal,
            },
        };
    }
}
