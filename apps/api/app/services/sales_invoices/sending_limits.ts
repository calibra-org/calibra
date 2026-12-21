import type { HttpContext } from "@adonisjs/core/http";
import { errors as limiterErrors } from "@adonisjs/limiter";
import limiter from "@adonisjs/limiter/services/main";

import { recordRateLimitThrottled } from "#services/metrics/domain_metrics";
import { currentTenantId } from "#services/tenant_context";

/**
 * Sending a sales invoice's link (`docs/invoices.md` §5.1): at most 5 sends an hour per document and
 * 60 an hour per member, so a stuck button or a script cannot text a customer (and spend the shop's
 * credit) in a loop. Send and renew share both budgets, since a renew can text the link too; the
 * messaging engine's per-recipient cap stays underneath. The services consume them only once the send
 * is permitted: a refused request (no phone, a live payment, an expired document) sends nothing, so
 * it must not lock the document out. The raw request rate is `admin_writes`' job.
 */
export const salesInvoiceSendLimits = { perDocument: 5, perMember: 60, window: "1 hour" };

/** Consumes one point of `key`, or throws the limiter's 429 after counting the throttle. */
async function consume(name: string, requests: number, key: string): Promise<void> {
    try {
        await limiter.use({ requests, duration: salesInvoiceSendLimits.window }).consume(key);
    } catch (error) {
        if (error instanceof limiterErrors.E_TOO_MANY_REQUESTS) recordRateLimitThrottled(name);
        throw error;
    }
}

/** Takes one send from the document's and the member's hourly budgets; 429 when either is used up. */
export async function consumeSendBudget(ctx: HttpContext, invoiceId: number): Promise<void> {
    const tenantId = String(currentTenantId());
    const member = ctx.auth.user?.id ?? `ip:${ctx.request.ip()}`;
    const documentKey = `sales_invoice_send:tenant:${tenantId}:invoice:${invoiceId}`;
    await consume("sales_invoice_send_document", salesInvoiceSendLimits.perDocument, documentKey);
    await consume(
        "sales_invoice_send_member",
        salesInvoiceSendLimits.perMember,
        `sales_invoice_send:tenant:${tenantId}:member:${String(member)}`,
    );
}
