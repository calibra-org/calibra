import logger from "@adonisjs/core/services/logger";
import db from "@adonisjs/lucid/services/db";

import type { SmsProvider } from "#services/messaging/contracts";
import { smsProvider } from "#services/messaging/sms_registry";
import { addDays, billingToday, daysBetween, toIsoDate } from "#services/platform/billing_dates";
import { BillingSettingsService } from "#services/platform/billing_settings_service";
import { InvoiceService } from "#services/platform/invoice_service";
import { subscriptionFromRow } from "#services/platform/subscription_service";
import { pauseOf, TenantLifecycleService } from "#services/platform/tenant_lifecycle_service";
import { toPersianDigits } from "#services/product_import/cell_normalizer";
import env from "#start/env";

function admin() {
    return db.connection("postgres_admin");
}

/** Days before `trial_ends_at` on which the owner gets a reminder text. */
export const TRIAL_REMINDER_DAYS = [3, 1] as const;

/** Invoice statuses that settle the post-trial period: paid, or forgiven by an operator's void. */
const SETTLED_INVOICE = new Set(["paid", "void"]);

export interface TrialRunSummary {
    today: string;
    scanned: number;
    reminded: number;
    paused: number;
}

/**
 * `tenants.attributes.trial`: what the job already did for the current `trial_ends_at`, so a re-run
 * (or a second worker) never texts twice and an operator who lifts a trial pause by hand is not
 * overruled the next night. An extended trial has a new end date, so it starts clean.
 */
interface TrialStamp {
    ends_at?: string;
    reminded?: number[];
    paused_at?: string;
}

function trialStampOf(attributes: unknown): TrialStamp {
    const raw = (attributes ?? {}) as { trial?: TrialStamp };
    return raw.trial && typeof raw.trial === "object" ? raw.trial : {};
}

/** The reminder text: the shop's name, the days left, and where to pay. No link (carriers filter them). */
export function trialReminderText(shopName: string, daysLeft: number): string {
    const when = daysLeft === 1 ? "فردا" : `${toPersianDigits(daysLeft)} روز دیگر`;
    return [
        `دورهٔ آزمایشی فروشگاه «${shopName}» در رایتی ${when} تمام می‌شود.`,
        "برای اینکه فروشگاه برای مشتری‌ها باز بماند، اشتراک را از پنل مدیریت فروشگاه پرداخت کنید.",
    ].join("\n");
}

/**
 * The self-serve trial's end (PLAN 8.6). Runs nightly before `billing-renew`, because the renew job
 * turns a trial into `active` when its post-trial invoice is missing, so the subscription status can't
 * tell an unpaid trial from a paid one. For every active self-serve shop (`attributes.signup`) whose
 * subscription has a `trial_ends_at`:
 *
 * - 3 days and 1 day before the end, text the owner through the platform `smsProvider()` (direct,
 *   not the shop's message outbox), once per end date.
 * - On or after the end, when the post-trial invoice (`sub:<id>:<trial_ends_at>`, issued here if the
 *   renew job has not yet) is neither paid nor void, pause the storefront: maintenance on through
 *   {@link TenantLifecycleService} as the system actor with `attributes.pause.reason = trial_expired`.
 *   A free plan issues no invoice and is never paused; a shop already in maintenance (review mode, an
 *   operator) is left alone and retried the next night.
 *
 * The pause is lifted by {@link liftTrialPauseAfterPayment} once an invoice is fully paid. Shops
 * provisioned from the console are out of scope: their trials stay the operator's call, as before.
 */
export class TrialService {
    constructor(private readonly opts: { sms?: SmsProvider } = {}) {}

    async run(todayOverride?: string): Promise<TrialRunSummary> {
        const settings = await BillingSettingsService.get();
        const today = billingToday(settings.timezone, todayOverride);
        const horizon = addDays(today, Math.max(...TRIAL_REMINDER_DAYS));
        const rows = (await admin()
            .from("subscriptions as s")
            .join("tenants as t", "t.id", "s.tenant_id")
            .where("t.status", "active")
            .whereNull("t.deleted_at")
            .whereRaw("t.attributes -> 'signup' IS NOT NULL")
            .whereNot("s.status", "canceled")
            .whereNotNull("s.trial_ends_at")
            .where("s.trial_ends_at", "<=", horizon)
            .select("s.*", "t.name as shop_name", "t.attributes as tenant_attributes", "t.maintenance_mode")
            .orderBy("s.id", "asc")) as Array<Record<string, unknown>>;

        const summary: TrialRunSummary = { today, scanned: rows.length, reminded: 0, paused: 0 };
        for (const row of rows) {
            try {
                const outcome = await this.handle(row, today);
                if (outcome === "reminded") summary.reminded += 1;
                if (outcome === "paused") summary.paused += 1;
            } catch (error) {
                logger.error({ err: error, tenantId: Number(row.tenant_id) }, "trial-lifecycle: shop skipped");
            }
        }
        return summary;
    }

    private async handle(row: Record<string, unknown>, today: string): Promise<"reminded" | "paused" | null> {
        const tenantId = Number(row.tenant_id);
        const endsAt = toIsoDate(row.trial_ends_at) as string;
        const stamp = trialStampOf(row.tenant_attributes);
        const current: TrialStamp = stamp.ends_at === endsAt ? stamp : { ends_at: endsAt };
        const daysLeft = daysBetween(today, endsAt);

        if (daysLeft > 0) {
            if (!(TRIAL_REMINDER_DAYS as readonly number[]).includes(daysLeft)) return null;
            if (current.reminded?.includes(daysLeft)) return null;
            const sent = await this.remind(tenantId, String(row.shop_name), row.billing_phone as string | null, daysLeft);
            if (!sent) return null;
            await this.saveStamp(tenantId, { ...current, reminded: [...(current.reminded ?? []), daysLeft] });
            return "reminded";
        }

        if (current.paused_at || row.maintenance_mode) return null;
        if (await this.postTrialSettled(row, endsAt, today)) return null;
        const paused = await new TenantLifecycleService().transition(null, tenantId, {
            action: "maintenance",
            enabled: true,
            pause: "trial_expired",
        });
        if (!paused) return null;
        await this.saveStamp(tenantId, { ...current, paused_at: new Date().toISOString() });
        return "paused";
    }

    /**
     * True when nothing is owed for the first paid period: its invoice is paid or void, or there is
     * none to issue (a free plan or price). A missing invoice is issued first, due on the trial end.
     */
    private async postTrialSettled(row: Record<string, unknown>, endsAt: string, today: string): Promise<boolean> {
        const subscriptionId = Number(row.id);
        return admin().transaction(async (trx) => {
            const key = `sub:${subscriptionId}:${endsAt}`;
            const existing = await trx.from("invoices").where("idempotency_key", key).select("status").first();
            if (existing) return SETTLED_INVOICE.has(String(existing.status));
            const locked = await trx.from("subscriptions").where("id", subscriptionId).forUpdate().first();
            if (!locked) return true;
            const sub = subscriptionFromRow(locked);
            const issued = await new InvoiceService(today).issueSubscriptionInvoice(trx, sub, endsAt, {
                planId: sub.pendingPlanId ?? sub.planId,
                cycle: sub.pendingBillingCycle ?? sub.billingCycle,
                dueAt: endsAt,
            });
            return issued === null;
        });
    }

    /** One reminder text to the owner; false (logged) when there is no phone or the provider refuses. */
    private async remind(tenantId: number, shopName: string, billingPhone: string | null, daysLeft: number): Promise<boolean> {
        const phone = billingPhone?.trim() || (await ownerPhone(tenantId));
        if (!phone) {
            logger.warn({ tenantId }, "trial-lifecycle: no owner phone for the reminder");
            return false;
        }
        try {
            const provider = this.opts.sms ?? smsProvider();
            await provider.sendText({
                to: phone,
                from: env.get("SMS_FROM") ?? null,
                text: trialReminderText(shopName, daysLeft),
            });
            return true;
        } catch (error) {
            logger.warn({ err: error, tenantId }, "trial-lifecycle: reminder text failed");
            return false;
        }
    }

    private async saveStamp(tenantId: number, stamp: TrialStamp): Promise<void> {
        await admin()
            .from("tenants")
            .where("id", tenantId)
            .update({ attributes: admin().raw("attributes || ?::jsonb", [JSON.stringify({ trial: stamp })]) });
    }
}

/** The shop's first live owner with a phone, or `null`. */
async function ownerPhone(tenantId: number): Promise<string | null> {
    const row = await admin()
        .from("users")
        .where("tenant_id", tenantId)
        .where("role", "admin")
        .whereNull("deleted_at")
        .whereNotNull("phone")
        .orderBy("id", "asc")
        .select("phone")
        .first();
    return row?.phone ?? null;
}

/**
 * The lift hook (PLAN 8.6): after an invoice of the shop becomes fully paid, a pause the trial job
 * set comes off (maintenance off, `attributes.pause` cleared, a system lifecycle event), but only
 * once no post-trial invoice (`sub:<id>:<trial_ends_at>`) is still open. Paying a renewal or an
 * ad-hoc invoice therefore leaves an unpaid trial closed. A pause with any other reason, or an
 * operator's maintenance, stays exactly as it is. Never throws: the payment is already committed,
 * and a failed lift is logged for an operator to finish by hand.
 */
export async function liftTrialPauseAfterPayment(tenantId: number): Promise<boolean> {
    try {
        const tenant = await admin()
            .from("tenants")
            .where("id", tenantId)
            .select("attributes", "maintenance_mode", "status")
            .first();
        if (!tenant || tenant.status !== "active" || !tenant.maintenance_mode) return false;
        if (pauseOf(tenant.attributes)?.reason !== "trial_expired") return false;
        if (await postTrialInvoiceOpen(tenantId)) return false;
        return await new TenantLifecycleService().transition(null, tenantId, {
            action: "maintenance",
            enabled: false,
            pause: "trial_expired",
        });
    } catch (error) {
        logger.error({ err: error, tenantId }, "trial-lifecycle: lifting the trial pause after a payment failed");
        return false;
    }
}

/** True when one of the shop's post-trial invoices (`sub:<id>:<trial_ends_at>`) is still open. */
async function postTrialInvoiceOpen(tenantId: number): Promise<boolean> {
    const subs = (await admin()
        .from("subscriptions")
        .where("tenant_id", tenantId)
        .whereNotNull("trial_ends_at")
        .select("id", "trial_ends_at")) as Array<{ id: number; trial_ends_at: unknown }>;
    const keys = subs.map((sub) => `sub:${sub.id}:${toIsoDate(sub.trial_ends_at)}`);
    if (keys.length === 0) return false;
    const open = await admin()
        .from("invoices")
        .where("tenant_id", tenantId)
        .whereIn("idempotency_key", keys)
        .where("status", "open")
        .select("id")
        .first();
    return Boolean(open);
}
