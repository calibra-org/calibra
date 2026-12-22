import { errors as limiterErrors } from "@adonisjs/limiter";
import limiter from "@adonisjs/limiter/services/main";

import { recordRateLimitThrottled } from "#services/metrics/domain_metrics";
import { currentTenantId } from "#services/tenant_context";

/** Who asked for a PDF: a member in the dashboard, or whoever holds the link. */
export type PdfAudience = "dashboard" | "link";

/**
 * Sales-invoice PDFs one shop may render (`docs/invoices.md` §5.2). The two audiences have a budget
 * each, so downloads through links never lock the shop's own members out.
 */
export const salesInvoicePdfLimit = { requests: 120, duration: "1 hour" };

/** The dashboard previews every layout it exports (§8.7), so a working member renders far more than a customer. */
export const salesInvoicePdfDashboardLimit = { requests: 400, duration: "1 hour" };

/**
 * Takes `renders` (one by default) from the shop's hourly budget; 429 when it is used up. Call it only when a render
 * follows: an unknown link or an outage renders nothing, so it must not cost the shop anything.
 */
export async function consumePdfBudget(audience: PdfAudience, renders = 1): Promise<void> {
    const limit = audience === "dashboard" ? salesInvoicePdfDashboardLimit : salesInvoicePdfLimit;
    try {
        await limiter.use(limit).consume(`sales_invoice_pdf:${audience}:tenant:${String(currentTenantId())}`, renders);
    } catch (error) {
        if (error instanceof limiterErrors.E_TOO_MANY_REQUESTS) recordRateLimitThrottled("sales_invoice_pdf");
        throw error;
    }
}
