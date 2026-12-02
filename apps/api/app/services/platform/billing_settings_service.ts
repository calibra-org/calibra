import type { HttpContext } from "@adonisjs/core/http";
import db from "@adonisjs/lucid/services/db";
import type { QueryClientContract, TransactionClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";

import { PlatformError } from "#exceptions/platform_error";
import { PlatformAudit } from "#services/platform/platform_audit";

function admin() {
    return db.connection("postgres_admin");
}

/** Typed view of the `billing_settings` singleton. */
export interface BillingSettings {
    timezone: string;
    displayCurrency: string;
    invoicePrefix: string;
    nextInvoiceSeq: number;
    invoiceDueDays: number;
    renewalLeadDays: number;
    graceDays: number;
    suspensionThresholdDays: number;
    reminderOffsets: number[];
    remindersEnabled: boolean;
    taxRateBp: number;
    sellerLegalName: string | null;
    sellerNationalId: string | null;
    sellerEconomicCode: string | null;
    sellerAddress: string | null;
    sellerPhone: string | null;
    bankCardNumber: string | null;
    bankIban: string | null;
    bankAccountHolder: string | null;
    bankName: string | null;
    replyToEmail: string | null;
    updatedAt: string;
}

/** Snake-case patch accepted by `PATCH /billing/settings` (already shape-validated by VineJS). */
export interface BillingSettingsPatch {
    timezone?: string;
    invoice_prefix?: string;
    next_invoice_seq?: number;
    invoice_due_days?: number;
    renewal_lead_days?: number;
    grace_days?: number;
    suspension_threshold_days?: number;
    reminder_offsets?: number[];
    reminders_enabled?: boolean;
    tax_rate_bp?: number;
    seller_legal_name?: string | null;
    seller_national_id?: string | null;
    seller_economic_code?: string | null;
    seller_address?: string | null;
    seller_phone?: string | null;
    bank_card_number?: string | null;
    bank_iban?: string | null;
    bank_account_holder?: string | null;
    bank_name?: string | null;
    reply_to_email?: string | null;
}

function fromRow(row: Record<string, any>): BillingSettings {
    return {
        timezone: row.timezone,
        displayCurrency: row.display_currency,
        invoicePrefix: row.invoice_prefix,
        nextInvoiceSeq: Number(row.next_invoice_seq),
        invoiceDueDays: Number(row.invoice_due_days),
        renewalLeadDays: Number(row.renewal_lead_days),
        graceDays: Number(row.grace_days),
        suspensionThresholdDays: Number(row.suspension_threshold_days),
        reminderOffsets: ((row.reminder_offsets ?? []) as Array<number | string>).map(Number),
        remindersEnabled: Boolean(row.reminders_enabled),
        taxRateBp: Number(row.tax_rate_bp),
        sellerLegalName: row.seller_legal_name ?? null,
        sellerNationalId: row.seller_national_id ?? null,
        sellerEconomicCode: row.seller_economic_code ?? null,
        sellerAddress: row.seller_address ?? null,
        sellerPhone: row.seller_phone ?? null,
        bankCardNumber: row.bank_card_number ?? null,
        bankIban: row.bank_iban ?? null,
        bankAccountHolder: row.bank_account_holder ?? null,
        bankName: row.bank_name ?? null,
        replyToEmail: row.reply_to_email ?? null,
        updatedAt: (row.updated_at instanceof Date ? row.updated_at : new Date(row.updated_at)).toISOString(),
    };
}

/** Wire shape (`PlatformBillingSettings`). */
export function toBillingSettings(s: BillingSettings) {
    return {
        timezone: s.timezone,
        display_currency: s.displayCurrency,
        invoice_prefix: s.invoicePrefix,
        next_invoice_seq: s.nextInvoiceSeq,
        invoice_due_days: s.invoiceDueDays,
        renewal_lead_days: s.renewalLeadDays,
        grace_days: s.graceDays,
        suspension_threshold_days: s.suspensionThresholdDays,
        reminder_offsets: s.reminderOffsets,
        reminders_enabled: s.remindersEnabled,
        tax_rate_bp: s.taxRateBp,
        seller_legal_name: s.sellerLegalName,
        seller_national_id: s.sellerNationalId,
        seller_economic_code: s.sellerEconomicCode,
        seller_address: s.sellerAddress,
        seller_phone: s.sellerPhone,
        bank_card_number: s.bankCardNumber,
        bank_iban: s.bankIban,
        bank_account_holder: s.bankAccountHolder,
        bank_name: s.bankName,
        reply_to_email: s.replyToEmail,
        updated_at: s.updatedAt,
    };
}

/** `CAL-001001` — the prefix plus the sequence zero-padded to six digits. */
export function formatInvoiceNumber(prefix: string, seq: number): string {
    return `${prefix}-${String(seq).padStart(6, "0")}`;
}

/**
 * Reads and writes the `billing_settings` singleton. The row is (re)created on demand, so a wiped
 * table (test truncation, a hand-cleaned DB) heals itself with the documented defaults. Invoice
 * numbering locks this row (`forUpdate`) inside the issuing transaction — see `InvoiceService`.
 */
export const BillingSettingsService = {
    async get(client: QueryClientContract | TransactionClientContract = admin()): Promise<BillingSettings> {
        /** A read stays a read: the row is created only when it is missing (a wiped table). */
        const row = await client.from("billing_settings").where("id", 1).first();
        if (row) return fromRow(row);
        await client.rawQuery(`INSERT INTO billing_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING`);
        return fromRow(await client.from("billing_settings").where("id", 1).first());
    },

    /** Same as {@link get} but row-locked for the rest of `trx` (numbering, settings writes). */
    async getForUpdate(trx: TransactionClientContract): Promise<BillingSettings> {
        await trx.rawQuery(`INSERT INTO billing_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING`);
        const row = await trx.from("billing_settings").where("id", 1).forUpdate().first();
        return fromRow(row);
    },

    async update(ctx: HttpContext, patch: BillingSettingsPatch): Promise<BillingSettings> {
        return admin().transaction(async (trx) => {
            const current = await this.getForUpdate(trx);

            if (patch.timezone !== undefined && !DateTime.now().setZone(patch.timezone).isValid) {
                throw new PlatformError(422, "E_INVALID_TIMEZONE", "Unknown IANA timezone", { field: "timezone" });
            }
            if (patch.next_invoice_seq !== undefined && patch.next_invoice_seq < current.nextInvoiceSeq) {
                throw new PlatformError(422, "E_SEQ_DECREASE", "The next invoice number can only increase", {
                    field: "next_invoice_seq",
                    current: current.nextInvoiceSeq,
                });
            }
            const grace = patch.grace_days ?? current.graceDays;
            const threshold = patch.suspension_threshold_days ?? current.suspensionThresholdDays;
            if (threshold < grace) {
                throw new PlatformError(
                    422,
                    "E_THRESHOLD_BELOW_GRACE",
                    "The suspension threshold can't be shorter than the grace period",
                    { field: "suspension_threshold_days" },
                );
            }
            let offsets: number[] | undefined;
            if (patch.reminder_offsets !== undefined) {
                offsets = [...new Set(patch.reminder_offsets)].sort((a, b) => a - b);
                if (offsets.length !== patch.reminder_offsets.length) {
                    throw new PlatformError(422, "E_DUPLICATE_OFFSET", "Reminder offsets must be unique", {
                        field: "reminder_offsets",
                    });
                }
            }

            const columns: Record<string, unknown> = {};
            for (const [key, value] of Object.entries(patch)) {
                if (value !== undefined && key !== "reminder_offsets") columns[key] = value;
            }
            if (offsets) columns.reminder_offsets = trx.raw("?::smallint[]", [`{${offsets.join(",")}}`]);
            if (Object.keys(columns).length > 0) {
                await trx
                    .from("billing_settings")
                    .where("id", 1)
                    .update({ ...columns, updated_at: DateTime.utc().toSQL() });
                await PlatformAudit.record(
                    ctx,
                    { action: "billing_settings.update", entityKind: "billing_settings", entityId: 1, payload: patch },
                    trx,
                );
            }
            return this.get(trx);
        });
    },
};
