import { BaseTransformer } from "@adonisjs/core/transformers";

import type ProductAlert from "#models/product_alert";
import { maskRecipient } from "#services/messaging/phone";

/** A shopper's own alert (storefront): their channels, target, state and the product card. */
export class ProductAlertTransformer extends BaseTransformer<{ alert: ProductAlert; product?: Record<string, unknown> | null }> {
    toObject() {
        const { alert, product } = this.resource;
        return {
            id: Number(alert.id),
            type: alert.type,
            status: alert.status,
            product_id: Number(alert.productId),
            variation_id: alert.variationId === null ? null : Number(alert.variationId),
            channels: alert.channelList,
            target_price: alert.targetPrice === null ? null : Number(alert.targetPrice),
            baseline_price: alert.baselinePrice === null ? null : Number(alert.baselinePrice),
            notified_price: alert.notifiedPrice === null ? null : Number(alert.notifiedPrice),
            email: alert.email ? maskRecipient(alert.email) : null,
            phone: alert.phone ? maskRecipient(alert.phone) : null,
            created_at: alert.createdAt?.toISO() ?? null,
            fulfilled_at: alert.fulfilledAt?.toISO() ?? null,
            cancelled_at: alert.cancelledAt?.toISO() ?? null,
            product: product ?? null,
        };
    }
}

/** An alert as the shop operator sees it on the product page (recipient masked). */
export class AdminProductAlertTransformer extends BaseTransformer<ProductAlert> {
    toObject() {
        const alert = this.resource;
        return {
            id: Number(alert.id),
            type: alert.type,
            status: alert.status,
            variation_id: alert.variationId === null ? null : Number(alert.variationId),
            customer_id: alert.customerId === null ? null : Number(alert.customerId),
            channels: alert.channelList,
            recipient: alert.phone ? maskRecipient(alert.phone) : alert.email ? maskRecipient(alert.email) : null,
            target_price: alert.targetPrice === null ? null : Number(alert.targetPrice),
            created_at: alert.createdAt?.toISO() ?? null,
            fulfilled_at: alert.fulfilledAt?.toISO() ?? null,
        };
    }
}
