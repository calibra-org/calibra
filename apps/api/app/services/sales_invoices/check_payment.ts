import type { HttpContext } from "@adonisjs/core/http";

import { salesInvoiceError } from "#exceptions/sales_invoice_error";
import type SalesInvoice from "#models/sales_invoice";
import { recordAudit } from "#services/admin_audit_log_service";
import { paymentService } from "#services/payment_service";
import { transition } from "#services/sales_invoices/invoice_rules";
import { auditPayload, findSalesInvoice, ruleState } from "#services/sales_invoices/invoice_service";
import { paymentStates } from "#services/sales_invoices/payment_state";

/**
 * «بررسی پرداخت» (`docs/invoices.md` §2.2, §6.5): asks the gateway about the live attempt now. The
 * engine settles or fails the order, and the paid listener settles the document. The document is read
 * without a lock: the engine locks the attempt, the order and then the document, the same order as a
 * PSP callback, so holding the document first could deadlock with one.
 */
export async function checkSalesInvoicePayment(ctx: HttpContext, id: number): Promise<SalesInvoice> {
    const invoice = await findSalesInvoice(id);
    const { paying, settled, attempt } = (await paymentStates([invoice])).get(id)!;
    const result = transition(ruleState(invoice, settled), { type: "check_payment" }, new Date(), paying);
    if (!result.ok) throw salesInvoiceError(result.error);
    const outcome = await paymentService.reconcileAttempt(attempt!.id);
    const settledInvoice = await findSalesInvoice(id);
    await recordAudit({
        ctx,
        action: "sales_invoice.check_payment",
        entityKind: "sales_invoice",
        entityId: id,
        payload: auditPayload(settledInvoice, { outcome }),
    });
    return settledInvoice;
}
