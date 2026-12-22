import emitter from "@adonisjs/core/services/emitter";
import { DateTime } from "luxon";

import { OrderStatus } from "#enums/order_status";
import AdminActionPerformed from "#events/admin_action_performed";
import AdminAuditLog from "#models/admin_audit_log";
import { CacheInvalidation } from "#services/cache_invalidation";
import { orderNotifications } from "#services/messaging/order_notifications";
import { notifyAdmins, nudgeOrderBells } from "#services/notifications/admin_notifier";
import { orderCustomerLabels } from "#services/notifications/order_customer_label";
import { recordFailedSalesInvoicePayment } from "#services/sales_invoices/failed_payment";
import { SALES_INVOICE_ORDER_SOURCE } from "#services/sales_invoices/invoice_rules";
import { settleSalesInvoice } from "#services/sales_invoices/mark_paid";
import { scheduleSampleRetirement } from "#services/samples/sample_retirement";

/**
 * Wire domain events to their listeners. Each listener does exactly one thing — keeping
 * the bus uni-directional + testable (see `emitter.fake()` for `assertEmitted` /
 * `assertNotEmitted` patterns).
 *
 * Add a new domain event by exporting a {@link BaseEvent} subclass under `app/events/`
 * and registering its handler below. Inline handlers are fine for one-shot mappings;
 * promote to `app/listeners/*.ts` when the handler grows past a few lines.
 */
emitter.on(AdminActionPerformed, async (event) => {
    try {
        const row = new AdminAuditLog();
        row.actorUserId = event.payload.actorUserId;
        row.action = event.payload.action;
        row.entityKind = event.payload.entityKind;
        row.entityId = event.payload.entityId;
        row.payload = event.payload.payload ?? {};
        row.ipAddress = event.payload.ipAddress ?? null;
        row.occurredAt = DateTime.utc();
        await row.save();
    } catch {
        /** Swallow — never let an audit failure break the actor's request. */
    }
});

/**
 * Order lifecycle → cache invalidation. Every status flip mutates per-customer aggregates and
 * the global counts/reports, so we invalidate `admin:customer:<id>` + `admin:customers` +
 * `admin:reports` on every transition. The fan-out is cheap (tag-only, not key-scan) and keeps
 * the admin dashboard honest with whatever the operator just did.
 *
 * Order:placed is a special case where the order is brand-new — invalidate broadly because the
 * counts (`new_30d`, etc.) move too.
 */
emitter.on("order:status_changed", async ({ order }) => {
    await CacheInvalidation.customerChanged(order.tenantId, order.customerId as bigint | number | null | undefined);
});
emitter.on("order:placed", async ({ order }) => {
    await CacheInvalidation.customerChanged(order.tenantId, order.customerId as bigint | number | null | undefined);
});
/**
 * A new order lands in every admin's notification bell (deep-links to the order preview). The
 * "placed by" label is the customer's name, else their masked phone or email; it stays blank for
 * a guest with none of them and renders as "Guest" in the reader's locale. An order placed by a sales
 * invoice's pay click is not a sale yet; its bell is `sales_invoice.paid`.
 */
emitter.on("order:placed", async ({ order }) => {
    if (order.createdVia === SALES_INVOICE_ORDER_SOURCE) return;
    const labels = await orderCustomerLabels([Number(order.id)]).catch(() => new Map<number, string>());
    await notifyAdmins({
        type: "order.placed",
        titleKey: "notifications.order_placed.title",
        bodyKey: "notifications.order_placed.body",
        params: { number: String(order.orderNumber), customer: labels.get(Number(order.id)) ?? "" },
        entityKind: "order",
        entityId: order.id,
    });
});
emitter.on("order:completed", async ({ order }) => {
    await CacheInvalidation.customerChanged(order.tenantId, order.customerId as bigint | number | null | undefined);
});
emitter.on("order:refunded", async ({ tenantId, customerId }) => {
    await CacheInvalidation.customerChanged(tenantId, customerId);
});

/**
 * Shopper + merchant notifications (SMS / email through the messaging engine). Each handler is
 * guarded — a failed notification never breaks the order flow — and idempotent per order, so a
 * replayed event never messages the shopper twice. Payment code is untouched: "payment received"
 * rides the `pending|on_hold → processing` transition the payment service already drives. A sales
 * invoice's order is silent when placed: the customer already holds the document's SMS.
 */
emitter.on("order:placed", async ({ order }) => {
    if (order.createdVia === SALES_INVOICE_ORDER_SOURCE) return;
    await orderNotifications.placed(order);
});
/**
 * One listener for both, in this order. Listeners of an event run at the same time on the request's
 * transaction, and settling works in a savepoint: a message queued by another listener meanwhile would
 * be undone with it when settling fails. A paid order settles the sales invoice it was made from
 * (`docs/invoices.md` §4.6).
 */
emitter.on("order:status_changed", async ({ order, from, to }) => {
    await orderNotifications.statusChanged(order, from, to);
    if (to === OrderStatus.Processing) await settleSalesInvoice(order);
    if (from === OrderStatus.Pending) await nudgeOrderBells(order.id);
});
/** The first real order retires the sample orders and customers of a new shop (`docs/samples.md`). */
emitter.on("order:placed", async ({ order }) => {
    await scheduleSampleRetirement(order);
});
emitter.on("order:status_changed", async ({ order }) => {
    await scheduleSampleRetirement(order);
});
/** A payment refused or cancelled at the bank goes into the history of its sales invoice (`docs/invoices.md` §2.1). */
emitter.on("payment:failed", recordFailedSalesInvoicePayment);
emitter.on("order:shipped", async ({ order, shipment }) => {
    await orderNotifications.shipped(order, shipment);
});
emitter.on("order:refunded", async ({ orderId, refundId, amountMinor }) => {
    await orderNotifications.refunded(orderId, refundId, amountMinor);
});
