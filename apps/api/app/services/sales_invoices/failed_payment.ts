import logger from "@adonisjs/core/services/logger";
import * as Sentry from "@sentry/node";

import type Order from "#models/order";
import SalesInvoice from "#models/sales_invoice";
import SalesInvoiceEvent from "#models/sales_invoice_event";
import { SALES_INVOICE_ORDER_SOURCE } from "#services/sales_invoices/invoice_rules";
import { writeEvent, type Writer } from "#services/sales_invoices/invoice_service";
import { withSavepoint } from "#services/savepoint";
import { currentTrx, maybeTenantContext } from "#services/tenant_context";

/** The engine acts for nobody. */
const SYSTEM_WRITER: Writer = { userId: null, grant: undefined, actorKind: "system" };

export interface FailedPayment {
    order: Order;
    attemptId: number;
    gatewayCode: string;
    /** The engine's stable reason code (`psp_failed`, `psp_cancelled`, `amount_mismatch`, …). */
    reason: string | null;
}

/**
 * The failed-payment listener (`start/events.ts`, `docs/invoices.md` §2.1): a payment that started and
 * then ended without money (refused or cancelled at the bank, or found unpaid by reconcile) goes into
 * the document's history, once per attempt however often the gateway reports it. One that could not
 * start is written by the pay click itself. The document is read without a lock, and an attempt already
 * written stops before the insert (which would wait for the document), so a late repeat never waits
 * for a pay click in progress. Never fails the settlement that triggered it.
 */
export async function recordFailedSalesInvoicePayment(failed: FailedPayment): Promise<void> {
    if (failed.order.createdVia !== SALES_INVOICE_ORDER_SOURCE || !maybeTenantContext()) return;
    const orderId = Number(failed.order.id);
    const trx = currentTrx();
    try {
        await withSavepoint(trx, async () => {
            const invoice = await SalesInvoice.query().where("order_id", orderId).first();
            if (invoice === null) return;
            const written = await SalesInvoiceEvent.query()
                .where("invoice_id", Number(invoice.id))
                .where("type", "pay_failed")
                .whereRaw("payload->>'attempt_id' = ?", [String(failed.attemptId)])
                .first();
            if (written !== null) return;
            await writeEvent(
                invoice,
                "pay_failed",
                SYSTEM_WRITER,
                { attempt_id: failed.attemptId, gateway_code: failed.gatewayCode, reason: failed.reason },
                trx,
            );
        });
    } catch (error) {
        logger.error({ err: error, order_id: orderId }, "sales invoice: a failed payment was not recorded");
        Sentry.captureException(error, { extra: { order_id: orderId, attempt_id: failed.attemptId } });
    }
}
