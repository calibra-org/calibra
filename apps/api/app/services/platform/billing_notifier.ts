import logger from "@adonisjs/core/services/logger";
import db from "@adonisjs/lucid/services/db";
import mail from "@adonisjs/mail/services/main";
import { DateTime } from "luxon";

import { PlatformError } from "#exceptions/platform_error";
import {
    type BillingMailInvoice,
    type BillingMailSeller,
    InvoiceIssuedMail,
    InvoiceReminderMail,
    PaymentReceivedMail,
} from "#mails/billing_mails";
import { toIsoDate } from "#services/platform/billing_dates";
import { type BillingSettings, BillingSettingsService } from "#services/platform/billing_settings_service";
import env from "#start/env";

function admin() {
    return db.connection("postgres_admin");
}

export type SkipReason = "mail_disabled" | "reminders_disabled" | "no_recipient" | "archived";

interface InvoiceContext {
    invoice: BillingMailInvoice & { id: number; tenantId: number; status: string };
    recipient: string | null;
    tenantStatus: string;
    seller: BillingMailSeller;
    settings: BillingSettings;
}

function sellerOf(s: BillingSettings): BillingMailSeller {
    return {
        legalName: s.sellerLegalName,
        cardNumber: s.bankCardNumber,
        iban: s.bankIban,
        holder: s.bankAccountHolder,
        bankName: s.bankName,
        replyTo: s.replyToEmail,
    };
}

/**
 * Billing email (spec §3.3). Gating is evaluated in order and, for reminders, recorded on
 * `invoice_reminders` as `skipped` with a reason: outbound mail disabled → `mail_disabled`,
 * reminders switched off (automatic cadence only) → `reminders_disabled`, no billing email →
 * `no_recipient`, shop archived → `archived`. The automatic cadence is idempotent through the partial
 * unique index on `(invoice_id, offset_days)`: a row that already exists means that day's reminder
 * went out (or was skipped) and nothing is sent again. `mailEnabled` is injectable for tests.
 */
export class BillingNotifier {
    constructor(private readonly opts: { mailEnabled?: boolean } = {}) {}

    private get mailEnabled(): boolean {
        return this.opts.mailEnabled ?? Boolean(env.get("MAIL_NOTIFICATIONS_ENABLED"));
    }

    private async context(invoiceId: number): Promise<InvoiceContext | null> {
        const row = await admin()
            .from("invoices as i")
            .join("tenants as t", "t.id", "i.tenant_id")
            .leftJoin("subscriptions as s", "s.tenant_id", "i.tenant_id")
            .where("i.id", invoiceId)
            .select("i.*", "t.name as tenant_name", "t.status as tenant_status", "s.billing_email")
            .first();
        if (!row) return null;
        const settings = await BillingSettingsService.get();
        return {
            invoice: {
                id: Number(row.id),
                tenantId: Number(row.tenant_id),
                status: row.status,
                number: row.number ?? "",
                shopName: row.tenant_name,
                amountDue: Number(row.amount_due),
                total: Number(row.total),
                dueAt: toIsoDate(row.due_at) ?? "",
            },
            recipient: row.billing_email ?? null,
            tenantStatus: row.tenant_status,
            seller: sellerOf(settings),
            settings,
        };
    }

    private skipReason(ctx: InvoiceContext, automatic: boolean): SkipReason | null {
        if (!this.mailEnabled) return "mail_disabled";
        if (automatic && !ctx.settings.remindersEnabled) return "reminders_disabled";
        if (!ctx.recipient) return "no_recipient";
        if (ctx.tenantStatus === "archived") return "archived";
        return null;
    }

    /**
     * Cadence reminder for `offset` days relative to `due_at`. Returns the outcome, or `duplicate`
     * when that day's row already exists.
     */
    async autoRemind(invoiceId: number, offset: number): Promise<"queued" | "skipped" | "failed" | "duplicate"> {
        const ctx = await this.context(invoiceId);
        if (!ctx || ctx.invoice.status !== "open") return "duplicate";
        const skip = this.skipReason(ctx, true);
        const inserted = await admin().rawQuery(
            `INSERT INTO invoice_reminders (invoice_id, offset_days, channel, recipient, status, skip_reason)
             VALUES (?, ?, 'email', ?, ?, ?)
             ON CONFLICT (invoice_id, offset_days) WHERE offset_days IS NOT NULL DO NOTHING
             RETURNING id`,
            [invoiceId, offset, ctx.recipient, skip ? "skipped" : "queued", skip] as unknown as string[],
        );
        const row = inserted.rows[0];
        if (!row) return "duplicate";
        if (skip) return "skipped";
        return this.deliver(
            Number(row.id),
            () => new InvoiceReminderMail({ to: ctx.recipient!, invoice: ctx.invoice, seller: ctx.seller, offset }),
        );
    }

    /** Operator-triggered reminder: at most one per hour per invoice; needs a recipient. */
    async manualRemind(invoiceId: number): Promise<"queued" | "skipped" | "failed"> {
        const ctx = await this.context(invoiceId);
        if (!ctx) throw new PlatformError(404, "E_INVOICE_NOT_FOUND", "Invoice not found");
        if (ctx.invoice.status !== "open" || !ctx.invoice.number) {
            throw new PlatformError(409, "E_INVOICE_NOT_OPEN", "Only an open, issued invoice can be reminded");
        }
        if (!ctx.recipient)
            throw new PlatformError(422, "E_NO_RECIPIENT", "This shop has no billing email", { field: "billing_email" });
        const recent = await admin()
            .from("invoice_reminders")
            .where("invoice_id", invoiceId)
            .whereNull("offset_days")
            .where("sent_at", ">", DateTime.utc().minus({ hours: 1 }).toSQL()!)
            .first();
        if (recent) throw new PlatformError(409, "E_REMINDER_RATE_LIMITED", "A reminder was sent within the last hour");
        const skip = this.skipReason(ctx, false);
        const rows = await admin()
            .table("invoice_reminders")
            .insert({
                invoice_id: invoiceId,
                offset_days: null,
                channel: "email",
                recipient: ctx.recipient,
                status: skip ? "skipped" : "queued",
                skip_reason: skip,
            })
            .returning(["id"]);
        if (skip) return "skipped";
        return this.deliver(
            Number(rows[0].id),
            () => new InvoiceReminderMail({ to: ctx.recipient!, invoice: ctx.invoice, seller: ctx.seller, offset: null }),
        );
    }

    private async deliver(reminderId: number, build: () => InvoiceReminderMail): Promise<"queued" | "failed"> {
        try {
            await mail.sendLater(build());
            return "queued";
        } catch (err) {
            logger.warn({ err, reminderId }, "billing reminder: send failed");
            await admin()
                .from("invoice_reminders")
                .where("id", reminderId)
                .update({ status: "failed", skip_reason: "send_failed" });
            return "failed";
        }
    }

    /** "Your invoice is ready" after the renewal job issues one. Best-effort; never throws. */
    async invoiceIssued(invoiceId: number): Promise<boolean> {
        const ctx = await this.context(invoiceId);
        if (!ctx || this.skipReason(ctx, false)) return false;
        try {
            await mail.sendLater(new InvoiceIssuedMail({ to: ctx.recipient!, invoice: ctx.invoice, seller: ctx.seller }));
            return true;
        } catch (err) {
            logger.warn({ err, invoiceId }, "billing: invoice-issued mail failed");
            return false;
        }
    }

    /** Receipt after a recorded payment. Best-effort; never throws. */
    async paymentReceived(paymentId: number): Promise<boolean> {
        const payment = await admin().from("payments").where("id", paymentId).first();
        if (!payment) return false;
        const ctx = await this.context(Number(payment.invoice_id));
        if (!ctx || this.skipReason(ctx, false)) return false;
        try {
            await mail.sendLater(
                new PaymentReceivedMail({
                    to: ctx.recipient!,
                    invoice: ctx.invoice,
                    seller: ctx.seller,
                    amount: Number(payment.amount),
                    reference: payment.reference ?? null,
                }),
            );
            return true;
        } catch (err) {
            logger.warn({ err, paymentId }, "billing: payment-received mail failed");
            return false;
        }
    }
}
