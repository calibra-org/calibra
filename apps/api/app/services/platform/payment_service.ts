import type { HttpContext } from "@adonisjs/core/http";
import lock from "@adonisjs/lock/services/main";
import db from "@adonisjs/lucid/services/db";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";

import { PlatformError } from "#exceptions/platform_error";
import { billingToday } from "#services/platform/billing_dates";
import { BillingSettingsService } from "#services/platform/billing_settings_service";
import { BillingStateService } from "#services/platform/billing_state_service";
import { PlatformAudit } from "#services/platform/platform_audit";

function admin() {
    return db.connection("postgres_admin");
}

export type PaymentMethod = "card_to_card" | "bank_transfer" | "cash" | "other";

export interface RecordPaymentInput {
    amount: number;
    method: PaymentMethod;
    reference?: string | null;
    paid_on: string;
    payer_name?: string | null;
    receipt_note?: string | null;
    allow_duplicate_reference?: boolean;
}

/** Methods whose bank trail always has a tracking number (کد پیگیری). */
const REFERENCE_REQUIRED: PaymentMethod[] = ["card_to_card", "bank_transfer"];

/** Hook M5 registers to send `PaymentReceivedMail` after a payment commits. */
export type PaymentRecordedHook = (paymentId: number) => Promise<void>;
let paymentRecordedHook: PaymentRecordedHook | null = null;
export function onPaymentRecorded(hook: PaymentRecordedHook | null): void {
    paymentRecordedHook = hook;
}

/**
 * Manual payments (spec §4.5). Recording runs under a per-invoice lock (`invoice:{id}`, 30s) so two
 * operators can't over-pay the same invoice; it validates against the locked row (`amount ≤
 * amount_due`, invoice open, `paid_on ≤ today`, a tracking number for card / bank transfers, no
 * duplicate reference unless overridden), moves the invoice to `paid` once covered, and reconciles
 * the shop. Reversal flips the payment and reopens a paid invoice.
 */
export class PaymentService {
    constructor(private readonly todayOverride?: string) {}

    async record(ctx: HttpContext, invoiceId: number, input: RecordPaymentInput) {
        const [acquired, result] = await lock
            .createLock(`invoice:${invoiceId}`, "30s")
            .runImmediately(() => this.recordLocked(ctx, invoiceId, input));
        if (!acquired) throw new PlatformError(409, "E_BUSY", "Another change to this invoice is in progress");
        if (paymentRecordedHook) {
            try {
                await paymentRecordedHook(result.paymentId);
            } catch {
                /** A receipt mail failure must never undo a recorded payment. */
            }
        }
        return result;
    }

    private async recordLocked(ctx: HttpContext, invoiceId: number, input: RecordPaymentInput) {
        const reference = input.reference?.trim() || null;
        if (REFERENCE_REQUIRED.includes(input.method) && !reference) {
            throw new PlatformError(422, "E_REFERENCE_REQUIRED", "A tracking number is required for this payment method", {
                field: "reference",
            });
        }
        return admin().transaction(async (trx) => {
            const settings = await BillingSettingsService.get(trx);
            const today = billingToday(settings.timezone, this.todayOverride);
            if (input.paid_on > today) {
                throw new PlatformError(422, "E_PAID_ON_FUTURE", "The payment date can't be in the future", { field: "paid_on" });
            }
            const invoice = await trx.from("invoices").where("id", invoiceId).forUpdate().first();
            if (!invoice) throw new PlatformError(404, "E_INVOICE_NOT_FOUND", "Invoice not found");
            if (invoice.status !== "open")
                throw new PlatformError(409, "E_INVOICE_NOT_OPEN", "Only an open invoice can take a payment");
            const due = Number(invoice.amount_due);
            if (input.amount > due) {
                throw new PlatformError(422, "E_AMOUNT_EXCEEDS_DUE", "The payment is larger than the amount due", {
                    field: "amount",
                    amount_due: due,
                });
            }
            if (reference && input.allow_duplicate_reference !== true) {
                const clash = await trx
                    .from("payments as p")
                    .join("invoices as i", "i.id", "p.invoice_id")
                    .where("p.method", input.method)
                    .where("p.reference", reference)
                    .where("p.status", "recorded")
                    .select("p.id", "i.number")
                    .first();
                if (clash) {
                    throw new PlatformError(
                        409,
                        "E_DUPLICATE_REFERENCE",
                        "A payment with this tracking number is already recorded",
                        {
                            field: "reference",
                            payment_id: Number(clash.id),
                            invoice_number: clash.number,
                        },
                    );
                }
            }

            const rows = await trx
                .table("payments")
                .insert({
                    tenant_id: invoice.tenant_id,
                    invoice_id: invoiceId,
                    amount: input.amount,
                    method: input.method,
                    reference,
                    paid_on: input.paid_on,
                    payer_name: input.payer_name ?? null,
                    receipt_note: input.receipt_note ?? null,
                    recorded_by_platform_user_id: ctx.platformUser ? Number(ctx.platformUser.id) : null,
                })
                .returning(["id"]);
            const paymentId = Number(rows[0].id);
            const paid = Number(invoice.amount_paid) + input.amount;
            const fullyPaid = paid >= Number(invoice.total);
            await trx
                .from("invoices")
                .where("id", invoiceId)
                .update({
                    amount_paid: paid,
                    ...(fullyPaid ? { status: "paid", paid_at: DateTime.utc().toSQL() } : {}),
                    updated_at: DateTime.utc().toSQL(),
                });
            const tenantId = Number(invoice.tenant_id);
            await PlatformAudit.record(
                ctx,
                {
                    action: "payment.record",
                    entityKind: "payment",
                    entityId: paymentId,
                    tenantId,
                    payload: { invoice_id: invoiceId, amount: input.amount, method: input.method, reference },
                },
                trx,
            );
            const { balance } = await BillingStateService.reconcile(trx, tenantId, { today: this.todayOverride, settings });
            const suggestRestore = await this.shouldSuggestRestore(trx, tenantId, balance);
            return { paymentId, invoiceId, tenantId, suggestRestore };
        });
    }

    /**
     * True when the shop is suspended, its latest suspension was for non-payment, and nothing is owed
     * any more — the console then offers a one-click restore (suspension stays a manual decision).
     */
    private async shouldSuggestRestore(trx: TransactionClientContract, tenantId: number, balance: number) {
        if (balance > 0) return false;
        const tenant = await trx.from("tenants").where("id", tenantId).select("status").first();
        if (tenant?.status !== "suspended") return false;
        const last = await trx
            .from("tenant_lifecycle_events")
            .where("tenant_id", tenantId)
            .where("kind", "suspended")
            .orderBy("occurred_at", "desc")
            .orderBy("id", "desc")
            .first();
        return last?.reason_code === "non_payment";
    }

    async reverse(ctx: HttpContext, paymentId: number, reason: string) {
        const payment = await admin().from("payments").where("id", paymentId).first();
        if (!payment) throw new PlatformError(404, "E_PAYMENT_NOT_FOUND", "Payment not found");
        const [acquired, result] = await lock.createLock(`invoice:${payment.invoice_id}`, "30s").runImmediately(() =>
            admin().transaction(async (trx) => {
                const fresh = await trx.from("payments").where("id", paymentId).forUpdate().first();
                if (fresh.status === "reversed")
                    throw new PlatformError(409, "E_ALREADY_REVERSED", "This payment is already reversed");
                const invoice = await trx.from("invoices").where("id", fresh.invoice_id).forUpdate().first();
                await trx
                    .from("payments")
                    .where("id", paymentId)
                    .update({ status: "reversed", reversed_at: DateTime.utc().toSQL(), reverse_reason: reason });
                const paid = Math.max(0, Number(invoice.amount_paid) - Number(fresh.amount));
                await trx
                    .from("invoices")
                    .where("id", invoice.id)
                    .update({
                        amount_paid: paid,
                        ...(invoice.status === "paid" ? { status: "open", paid_at: null } : {}),
                        updated_at: DateTime.utc().toSQL(),
                    });
                await PlatformAudit.record(
                    ctx,
                    {
                        action: "payment.reverse",
                        entityKind: "payment",
                        entityId: paymentId,
                        tenantId: Number(fresh.tenant_id),
                        payload: { invoice_id: Number(invoice.id), amount: Number(fresh.amount), reason },
                    },
                    trx,
                );
                await BillingStateService.reconcile(trx, Number(fresh.tenant_id), { today: this.todayOverride });
                return { invoiceId: Number(invoice.id), tenantId: Number(fresh.tenant_id) };
            }),
        );
        if (!acquired) throw new PlatformError(409, "E_BUSY", "Another change to this invoice is in progress");
        return result;
    }
}
