import { BaseTransformer } from "@adonisjs/core/transformers";

import type ReturnRequest from "#models/return_request";
import type ReturnRequestItem from "#models/return_request_item";
import { publicUrlForKey } from "#services/media_storage";
import { snapshotVariantTerms, variantLabel } from "#services/order_variant_terms";
import { lineRefundAmounts } from "#services/return_service";
import { lineImageUrl } from "#transformers/order_transformer";

function photoUrls(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((key): key is string => typeof key === "string").map(publicUrlForKey) : [];
}

/**
 * Return request shapes. `forShopper` is the account detail (items with thumbnails, photos, the
 * shop's note); `forOrderSummary` is the compact row on the order page; `forAdmin` adds the
 * customer and who decided. Item thumbnails resolve only when the caller preloaded
 * `items.lineItem.product.images.media` / `items.lineItem.variation.image`.
 */
export default class ReturnRequestTransformer extends BaseTransformer<ReturnRequest> {
    toObject() {
        return this.forShopper();
    }

    forOrderSummary() {
        const r = this.resource;
        const items = (r.$preloaded.items as ReturnRequestItem[] | undefined) ?? [];
        return {
            id: Number(r.id),
            return_number: Number(r.returnNumber),
            status: r.status,
            reason: r.reason,
            item_count: items.reduce((sum, item) => sum + item.quantity, 0),
            refund_amount: r.refundAmountMinor === null ? null : Number(r.refundAmountMinor),
            requested_at: r.requestedAt?.toISO() ?? null,
        };
    }

    forShopper() {
        const r = this.resource;
        const items = (r.$preloaded.items as ReturnRequestItem[] | undefined) ?? [];
        const order = r.$preloaded.order as unknown as { orderNumber: number | bigint } | undefined;
        return {
            ...this.forOrderSummary(),
            order_id: Number(r.orderId),
            order_number: order ? Number(order.orderNumber) : null,
            description: r.description ?? null,
            photos: photoUrls(r.photos),
            admin_note: r.adminNote ?? null,
            decided_at: r.decidedAt?.toISO() ?? null,
            received_at: r.receivedAt?.toISO() ?? null,
            refunded_at: r.refundedAt?.toISO() ?? null,
            cancelled_at: r.cancelledAt?.toISO() ?? null,
            items: items.map((item) => {
                const line = item.$preloaded.lineItem as ReturnRequestItem["lineItem"] | undefined;
                return {
                    id: Number(item.id),
                    order_line_item_id: Number(item.orderLineItemId),
                    name: line?.nameSnapshot ?? null,
                    sku: line?.skuSnapshot ?? null,
                    /** «مشکی / ۱۲۸GB» from the line's snapshot; `null` for simple products and older lines. */
                    variant_label: line ? variantLabel(snapshotVariantTerms(line.attributesSnapshot)) : null,
                    quantity: item.quantity,
                    image_url: line ? lineImageUrl(line) : null,
                    refund_estimate: line ? lineRefundAmounts(line, item.quantity).amount : 0,
                };
            }),
        };
    }

    forAdmin() {
        const r = this.resource;
        const customer = r.$preloaded.customer as unknown as
            | { id: number | bigint; firstName: string | null; lastName: string | null; phone: string | null }
            | null
            | undefined;
        const decidedBy = r.$preloaded.decidedBy as unknown as
            | { id: number | bigint; displayName: string | null; email: unknown }
            | null
            | undefined;
        const order = r.$preloaded.order as unknown as { grandTotal: number | bigint | string; status: string } | undefined;
        return {
            ...this.forShopper(),
            refund_id: r.refundId === null ? null : Number(r.refundId),
            order_total_minor: order ? Number(order.grandTotal) : null,
            order_status: order?.status ?? null,
            customer: customer
                ? {
                      id: Number(customer.id),
                      name: [customer.firstName, customer.lastName].filter(Boolean).join(" "),
                      phone: customer.phone ?? null,
                  }
                : null,
            /** Who approved or rejected it, by name only: an email is never shown as a person's name. */
            decided_by: decidedBy ? { id: Number(decidedBy.id), name: decidedBy.displayName?.trim() || null } : null,
            created_at: r.createdAt?.toISO() ?? null,
            updated_at: r.updatedAt?.toISO() ?? null,
        };
    }
}
