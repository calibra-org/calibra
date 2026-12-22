import logger from "@adonisjs/core/services/logger";
import * as Sentry from "@sentry/node";
import { DateTime } from "luxon";

import Order from "#models/order";
import SalesInvoice from "#models/sales_invoice";
import { recordAudit } from "#services/admin_audit_log_service";
import { notifyOwnersNewOrder } from "#services/messaging/order_notifications";
import { notifyAdmins } from "#services/notifications/admin_notifier";
import { customerLabel } from "#services/notifications/order_customer_label";
import { SALES_INVOICE_ORDER_SOURCE, transition } from "#services/sales_invoices/invoice_rules";
import { auditPayload, ruleState, writeEvent, type Writer } from "#services/sales_invoices/invoice_service";
import { documentNumber, formattedTotal, SALES_INVOICE_ENTITY_KIND, shopTextLocale } from "#services/sales_invoices/sending";
import { withSavepoint } from "#services/savepoint";
import { currentTrx, maybeTenantContext } from "#services/tenant_context";
import { nextNumber } from "#services/tenant_numbering_service";

/** The engine and the sweep act for nobody. */
const SYSTEM_WRITER: Writer = { userId: null, grant: undefined, actorKind: "system" };

/** The document that pays through `orderId`, locked; `null` for any other order. */
async function documentOfOrder(orderId: number): Promise<SalesInvoice | null> {
    return SalesInvoice.query().where("order_id", orderId).forUpdate().first();
}

/**
 * A verified payment settles its document (`docs/invoices.md` §4.6): paid, a proforma becomes an
 * invoice with its number, the sale is dated to the payment in every report, and the team hears of it
 * (the owners' new-order email, the bell, the audit log). Idempotent: the paid listener and the sweep
 * may both call it. Returns whether this call settled the document.
 */
export async function markSalesInvoicePaid(orderId: number): Promise<boolean> {
    const trx = currentTrx();
    const invoice = await documentOfOrder(orderId);
    if (invoice === null || invoice.status === "paid") return false;
    // oxlint-disable-next-line raayti/orders-listed-scope -- the one order that was just paid, by id
    const order = await Order.query().where("id", orderId).firstOrFail();
    if (order.datePaidAt === null) return false;

    const result = transition(ruleState(invoice, true), { type: "payment_verified" }, DateTime.utc().toJSDate(), false);
    if (!result.ok) {
        /** Nothing lets a document close while its payment is live, so this is money against a closed document. */
        Sentry.captureMessage("sales_invoice_paid_while_closed", {
            level: "error",
            extra: { invoice_id: Number(invoice.id), order_id: orderId, status: invoice.status },
        });
        return false;
    }
    const { effects } = result;
    const offeredKind = invoice.kind;
    const offeredNumber = documentNumber(invoice) ?? "";

    invoice.useTransaction(trx);
    invoice.status = effects.to;
    invoice.kind = effects.kind;
    invoice.paidAt = order.datePaidAt;
    if (effects.allocateInvoiceNumber) invoice.invoiceNumber = await nextNumber("sales_invoice");
    if (effects.clearPayLock) invoice.payLockUntil = null;
    await invoice.save();
    /** Through SQL: the engine still holds its own instance of this order and saves it afterwards. */
    // oxlint-disable-next-line raayti/orders-listed-scope -- dates the one order that was just paid
    await trx.from("orders").where("id", orderId).update({ created_at: order.datePaidAt.toISO() });

    for (const type of effects.events) {
        const payload =
            type === "converted"
                ? { proforma_number: Number(invoice.proformaNumber), invoice_number: Number(invoice.invoiceNumber) }
                : { order_id: orderId, amount: Number(order.grandTotal), gateway_code: order.paymentMethodCodeSnapshot };
        await writeEvent(invoice, type, SYSTEM_WRITER, payload, trx);
    }
    await recordAudit({
        action: "sales_invoice.paid",
        entityKind: SALES_INVOICE_ENTITY_KIND,
        entityId: invoice.id,
        payload: auditPayload(invoice, { order_id: orderId, invoice_number: Number(invoice.invoiceNumber) }),
        trx,
    });

    const buyer = invoice.buyer ?? {};
    const customer = customerLabel({
        name: [buyer.first_name, buyer.last_name].filter(Boolean).join(" ") || buyer.company_name,
        phone: buyer.phone,
    });
    await notifyOwnersNewOrder(order, { customer });
    await notifyAdmins({
        type: "sales_invoice.paid",
        titleKey: `notifications.sales_invoice_paid.title_${offeredKind}`,
        bodyKey: "notifications.sales_invoice_paid.body",
        params: { number: offeredNumber, total: await formattedTotal(invoice, { locale: await shopTextLocale() }), customer },
        entityKind: SALES_INVOICE_ENTITY_KIND,
        entityId: Number(invoice.id),
    });
    return true;
}

/**
 * The paid listener (`start/events.ts`): never fails the payment that triggered it. What it could not
 * do is undone as a whole and the sweep repairs it within minutes; until then the views derive «paid»
 * from the order itself.
 */
export async function settleSalesInvoice(order: Order): Promise<void> {
    if (order.createdVia !== SALES_INVOICE_ORDER_SOURCE || !maybeTenantContext()) return;
    try {
        await withSavepoint(currentTrx(), () => markSalesInvoicePaid(Number(order.id)));
    } catch (error) {
        logger.error({ err: error, order_id: Number(order.id) }, "sales invoice could not be marked paid");
        Sentry.captureException(error, { extra: { order_id: Number(order.id) } });
    }
}
