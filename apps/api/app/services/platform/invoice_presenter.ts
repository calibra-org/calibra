import db from "@adonisjs/lucid/services/db";

import { PlatformError } from "#exceptions/platform_error";
import { billingToday, toIsoDate } from "#services/platform/billing_dates";
import { type BillingSettings, BillingSettingsService } from "#services/platform/billing_settings_service";
import { deriveInvoiceState } from "#services/platform/billing_state_service";

function admin() {
    return db.connection("postgres_admin");
}

function iso(value: unknown): string | null {
    if (value === null || value === undefined) return null;
    return (value instanceof Date ? value : new Date(String(value))).toISOString();
}

const INVOICE_COLUMNS = ["i.*", "t.name as tenant_name", "t.slug as tenant_slug", "t.status as tenant_status"] as const;

/** `PlatformInvoiceListItem` from a joined invoices × tenants row. */
export function toInvoiceListItem(row: Record<string, any>, today: string, settings: BillingSettings) {
    const dueAt = toIsoDate(row.due_at);
    const { state, daysOverdue } = deriveInvoiceState({ status: row.status, due_at: dueAt }, today, settings);
    return {
        id: Number(row.id),
        number: row.number ?? null,
        status: row.status,
        derived_state: state,
        days_overdue: daysOverdue,
        kind: row.kind,
        tenant: { id: Number(row.tenant_id), name: row.tenant_name, slug: row.tenant_slug, status: row.tenant_status },
        currency_code: row.currency_code,
        total: Number(row.total),
        amount_paid: Number(row.amount_paid),
        amount_due: Number(row.amount_due),
        period_start: toIsoDate(row.period_start),
        period_end: toIsoDate(row.period_end),
        issued_at: iso(row.issued_at),
        due_at: dueAt,
        created_at: iso(row.created_at)!,
    };
}

/** `PlatformPayment` from a payments × invoices × tenants × platform_users row. */
export function toPayment(row: Record<string, any>) {
    return {
        id: Number(row.id),
        invoice: { id: Number(row.invoice_id), number: row.invoice_number ?? null },
        tenant: { id: Number(row.tenant_id), name: row.tenant_name, slug: row.tenant_slug, status: row.tenant_status },
        amount: Number(row.amount),
        method: row.method,
        reference: row.reference ?? null,
        paid_on: toIsoDate(row.paid_on)!,
        payer_name: row.payer_name ?? null,
        receipt_note: row.receipt_note ?? null,
        status: row.status,
        reversed_at: iso(row.reversed_at),
        reverse_reason: row.reverse_reason ?? null,
        recorded_by: row.recorder_id ? { id: Number(row.recorder_id), name: String(row.recorder_name ?? "") } : null,
        created_at: iso(row.created_at)!,
    };
}

export function paymentsQuery() {
    return admin()
        .from("payments as p")
        .join("invoices as i", "i.id", "p.invoice_id")
        .join("tenants as t", "t.id", "p.tenant_id")
        .leftJoin("platform_users as u", "u.id", "p.recorded_by_platform_user_id")
        .select(
            "p.*",
            "i.number as invoice_number",
            "t.name as tenant_name",
            "t.slug as tenant_slug",
            "t.status as tenant_status",
            "u.id as recorder_id",
            "u.name as recorder_name",
        );
}

/** Seller block printed on invoices (`PlatformSellerProfile`). */
export function toSellerProfile(s: BillingSettings) {
    return {
        legal_name: s.sellerLegalName,
        national_id: s.sellerNationalId,
        economic_code: s.sellerEconomicCode,
        address: s.sellerAddress,
        phone: s.sellerPhone,
        bank_card_number: s.bankCardNumber,
        bank_iban: s.bankIban,
        bank_account_holder: s.bankAccountHolder,
        bank_name: s.bankName,
        reply_to_email: s.replyToEmail,
    };
}

/** Builds the invoice wire shapes (list rows in id order, and the full detail). */
export const InvoicePresenter = {
    async list(ids: number[]) {
        if (ids.length === 0) return [];
        const settings = await BillingSettingsService.get();
        const today = billingToday(settings.timezone);
        const rows = await admin()
            .from("invoices as i")
            .join("tenants as t", "t.id", "i.tenant_id")
            .whereIn("i.id", ids)
            .select(...INVOICE_COLUMNS);
        const byId = new Map(rows.map((r: Record<string, any>) => [Number(r.id), r]));
        return ids.filter((id) => byId.has(id)).map((id) => toInvoiceListItem(byId.get(id)!, today, settings));
    },

    async detail(id: number) {
        const client = admin();
        const row = await client
            .from("invoices as i")
            .join("tenants as t", "t.id", "i.tenant_id")
            .where("i.id", id)
            .select(...INVOICE_COLUMNS)
            .first();
        if (!row) throw new PlatformError(404, "E_INVOICE_NOT_FOUND", "Invoice not found");
        const settings = await BillingSettingsService.get(client);
        const today = billingToday(settings.timezone);
        const base = toInvoiceListItem(row, today, settings);
        const lines = await client.from("invoice_lines").where("invoice_id", id).orderBy("position", "asc").orderBy("id", "asc");
        const payments = await paymentsQuery().where("p.invoice_id", id).orderBy("p.paid_on", "desc").orderBy("p.id", "desc");
        const reminders = await client
            .from("invoice_reminders")
            .where("invoice_id", id)
            .orderBy("sent_at", "desc")
            .orderBy("id", "desc");
        const sub = await client.from("subscriptions").where("tenant_id", row.tenant_id).first();
        const open = row.status === "open";
        return {
            ...base,
            subtotal: Number(row.subtotal),
            discount_total: Number(row.discount_total),
            tax_total: Number(row.tax_total),
            tax_rate_bp: settings.taxRateBp,
            paid_at: iso(row.paid_at),
            voided_at: iso(row.voided_at),
            void_reason: row.void_reason ?? null,
            flagged_at: iso(row.flagged_at),
            notes: row.notes ?? null,
            internal_note: row.internal_note ?? null,
            lines: lines.map((l: Record<string, any>) => ({
                id: Number(l.id),
                position: Number(l.position),
                kind: l.kind,
                description: l.description,
                quantity: Number(l.quantity),
                unit_amount: Number(l.unit_amount),
                line_total: Number(l.line_total),
                plan_id: l.plan_id === null ? null : Number(l.plan_id),
                period_start: toIsoDate(l.period_start),
                period_end: toIsoDate(l.period_end),
            })),
            payments: payments.map(toPayment),
            reminders: reminders.map((r: Record<string, any>) => ({
                id: Number(r.id),
                offset_days: r.offset_days === null ? null : Number(r.offset_days),
                channel: r.channel,
                recipient: r.recipient ?? null,
                status: r.status,
                skip_reason: r.skip_reason ?? null,
                sent_at: iso(r.sent_at)!,
            })),
            seller: toSellerProfile(settings),
            billing_contact: {
                name: sub?.billing_name ?? null,
                email: sub?.billing_email ?? null,
                phone: sub?.billing_phone ?? null,
            },
            can: {
                issue: row.status === "draft",
                edit: row.status === "draft",
                delete: row.status === "draft",
                void: open && Number(row.amount_paid) === 0,
                mark_uncollectible: open,
                reopen: row.status === "uncollectible",
                record_payment: open,
                send_reminder: open && Boolean(sub?.billing_email),
            },
        };
    },
};
