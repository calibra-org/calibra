import type { HttpContext } from "@adonisjs/core/http";
import db from "@adonisjs/lucid/services/db";

import { can } from "#authz/capabilities";
import { toIsoDate } from "#services/platform/billing_dates";
import { BillingSettingsService } from "#services/platform/billing_settings_service";
import { shopSubscription } from "#services/platform/shop_subscription";
import { currentTenantId } from "#services/tenant_context";

function admin() {
    return db.connection("postgres_admin");
}

/**
 * The shop's own subscription, read-only, for the admin's trial banner and `/subscription` page (PLAN
 * 8.6). Subscriptions, invoices and billing settings are control-plane tables, so they are read on
 * `postgres_admin` with the request's tenant as an explicit filter: an owner only ever sees their own
 * shop. There is no online payment yet (8.6b): the page shows the open invoices with the platform's
 * bank details and support phone, and an operator records the payment in the console.
 */
export default class AdminSubscriptionController {
    /**
     * `GET /api/v1/admin/subscription` — status, trial end, the system pause; plus the open invoices
     * and how to pay them only for a role holding `billing.manage` (§4.2: staff and admins see the
     * trial banner, not the invoices).
     */
    async show(ctx: HttpContext) {
        const tenantId = String(currentTenantId());
        const billing = can(ctx.auth.getUserOrFail().role, "billing.manage");
        const summary = await shopSubscription(tenantId);
        if (!billing) return { data: summary };
        const settings = await BillingSettingsService.get();
        const invoices = await admin()
            .from("invoices")
            .where("tenant_id", tenantId)
            .where("status", "open")
            .orderBy("due_at", "asc")
            .orderBy("id", "asc")
            .select("id", "number", "total", "amount_due", "due_at", "period_start", "period_end");
        return {
            data: {
                ...summary,
                open_invoices: invoices.map((row: Record<string, unknown>) => ({
                    id: Number(row.id),
                    number: (row.number as string | null) ?? null,
                    total: Number(row.total),
                    amount_due: Number(row.amount_due),
                    due_at: toIsoDate(row.due_at),
                    period_start: toIsoDate(row.period_start),
                    period_end: toIsoDate(row.period_end),
                })),
                pay_to: {
                    support_phone: settings.sellerPhone,
                    bank_card_number: settings.bankCardNumber,
                    bank_iban: settings.bankIban,
                    bank_account_holder: settings.bankAccountHolder,
                    bank_name: settings.bankName,
                },
            },
        };
    }
}
