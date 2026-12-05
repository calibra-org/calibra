import db from "@adonisjs/lucid/services/db";

import { toIsoDate } from "#services/platform/billing_dates";
import { BillingSettingsService } from "#services/platform/billing_settings_service";
import { pauseOf } from "#services/platform/tenant_lifecycle_service";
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
    /** `GET /api/v1/admin/subscription` — status, trial end, the system pause, open invoices and how to pay. */
    async show() {
        const tenantId = String(currentTenantId());
        const [tenant, sub, settings] = await Promise.all([
            admin().from("tenants").where("id", tenantId).select("attributes", "maintenance_mode").first(),
            admin()
                .from("subscriptions as s")
                .join("plans as p", "p.id", "s.plan_id")
                .where("s.tenant_id", tenantId)
                .select("s.status", "s.billing_cycle", "s.trial_ends_at", "s.current_period_end", "p.name as plan_name")
                .first(),
            BillingSettingsService.get(),
        ]);
        const invoices = await admin()
            .from("invoices")
            .where("tenant_id", tenantId)
            .where("status", "open")
            .orderBy("due_at", "asc")
            .orderBy("id", "asc")
            .select("id", "number", "total", "amount_due", "due_at", "period_start", "period_end");
        const pause = tenant?.maintenance_mode ? pauseOf(tenant.attributes) : null;
        return {
            data: {
                status: sub?.status ?? null,
                plan_name: sub?.plan_name ?? null,
                billing_cycle: sub?.billing_cycle ?? null,
                trial_ends_at: toIsoDate(sub?.trial_ends_at),
                current_period_end: toIsoDate(sub?.current_period_end),
                paused_reason: pause?.reason ?? null,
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
