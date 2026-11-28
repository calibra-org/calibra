import type { HttpContext } from "@adonisjs/core/http";
import db from "@adonisjs/lucid/services/db";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";

import { PlatformError } from "#exceptions/platform_error";
import { addCycle, addDays, billingToday, toIsoDate } from "#services/platform/billing_dates";
import { type BillingSettings, BillingSettingsService, formatInvoiceNumber } from "#services/platform/billing_settings_service";
import { BillingStateService } from "#services/platform/billing_state_service";
import { PlatformAudit } from "#services/platform/platform_audit";
import { planFromRow, planPrice, type SubscriptionRow } from "#services/platform/subscription_service";

function admin() {
    return db.connection("postgres_admin");
}

export type InvoiceKind = "subscription" | "setup" | "manual";
export type LineKind = "plan" | "setup" | "discount" | "adjustment" | "custom";

export interface LineInput {
    kind: LineKind;
    description: string;
    quantity: number;
    unit_amount: number;
    plan_id?: number | null;
    period_start?: string | null;
    period_end?: string | null;
}

export interface Totals {
    subtotal: number;
    discountTotal: number;
    taxTotal: number;
    total: number;
    lines: Array<LineInput & { line_total: number }>;
}

/**
 * Server-side invoice math (spec §2.2): `line_total = quantity × unit_amount`, negated for
 * `discount` lines; subtotal = Σ positive, discount = −Σ negative, tax = round((subtotal − discount) ×
 * bp / 10 000), total = subtotal − discount + tax. Discounts can't push the taxable base below 0.
 */
export function computeTotals(lines: LineInput[], taxRateBp: number): Totals {
    const priced = lines.map((line) => {
        const gross = line.quantity * line.unit_amount;
        return { ...line, line_total: line.kind === "discount" ? -gross : gross };
    });
    const subtotal = priced.filter((l) => l.line_total > 0).reduce((s, l) => s + l.line_total, 0);
    const rawDiscount = -priced.filter((l) => l.line_total < 0).reduce((s, l) => s + l.line_total, 0);
    const discountTotal = Math.min(rawDiscount, subtotal);
    const taxTotal = Math.round(((subtotal - discountTotal) * taxRateBp) / 10_000);
    return { subtotal, discountTotal, taxTotal, total: subtotal - discountTotal + taxTotal, lines: priced };
}

/** Jalali date for invoice line descriptions (`fa-IR` Persian calendar). */
function jalali(date: string): string {
    return new Intl.DateTimeFormat("fa-IR-u-ca-persian", { dateStyle: "medium", timeZone: "UTC" }).format(
        new Date(`${date}T00:00:00Z`),
    );
}

function actorOf(ctx: HttpContext | null): number | null {
    return ctx?.platformUser ? Number(ctx.platformUser.id) : null;
}

export interface CreateInvoiceInput {
    tenant_id: number;
    kind: "manual" | "setup";
    lines: LineInput[];
    due_at?: string | null;
    notes?: string | null;
    internal_note?: string | null;
    issue: boolean;
}

/**
 * Invoice lifecycle (spec §2.3 / §4.4): drafts are freely editable and deletable; issuing assigns a
 * gapless number from the row-locked `billing_settings` sequence; an open invoice is paid by
 * payments, voided (only with nothing paid), or written off as uncollectible (and reopened). Every
 * mutation runs in one `postgres_admin` transaction, audits, and ends with
 * `BillingStateService.reconcile` for the shop.
 */
export class InvoiceService {
    constructor(private readonly todayOverride?: string) {}

    private today(settings: BillingSettings): string {
        return billingToday(settings.timezone, this.todayOverride);
    }

    async lock(trx: TransactionClientContract, id: number) {
        const row = await trx.from("invoices").where("id", id).forUpdate().first();
        if (!row) throw new PlatformError(404, "E_INVOICE_NOT_FOUND", "Invoice not found");
        return row as Record<string, any>;
    }

    private async writeLines(trx: TransactionClientContract, invoiceId: number, lines: Totals["lines"]) {
        await trx.from("invoice_lines").where("invoice_id", invoiceId).delete();
        if (lines.length === 0) return;
        await trx.table("invoice_lines").multiInsert(
            lines.map((line, position) => ({
                invoice_id: invoiceId,
                position,
                kind: line.kind,
                description: line.description,
                quantity: line.quantity,
                unit_amount: line.unit_amount,
                line_total: line.line_total,
                plan_id: line.plan_id ?? null,
                period_start: line.period_start ?? null,
                period_end: line.period_end ?? null,
            })),
        );
    }

    /**
     * Number + issue a draft inside `trx`: lock the settings row (serializing concurrent issues so the
     * sequence never skips or repeats), stamp `issued_at`, and set `due_at` (given, else today +
     * `invoice_due_days`).
     */
    async issueInTrx(trx: TransactionClientContract, invoiceId: number, dueAt?: string | null): Promise<string> {
        const settings = await BillingSettingsService.getForUpdate(trx);
        const number = formatInvoiceNumber(settings.invoicePrefix, settings.nextInvoiceSeq);
        await trx
            .from("billing_settings")
            .where("id", 1)
            .update({ next_invoice_seq: settings.nextInvoiceSeq + 1 });
        await trx
            .from("invoices")
            .where("id", invoiceId)
            .update({
                number,
                status: "open",
                issued_at: DateTime.utc().toSQL(),
                due_at: dueAt ?? addDays(this.today(settings), settings.invoiceDueDays),
                updated_at: DateTime.utc().toSQL(),
            });
        return number;
    }

    async create(ctx: HttpContext, input: CreateInvoiceInput): Promise<number> {
        const tenant = await admin().from("tenants").where("id", input.tenant_id).whereNull("deleted_at").first();
        if (!tenant) throw new PlatformError(422, "E_TENANT_NOT_FOUND", "Shop not found", { field: "tenant_id" });
        return admin().transaction(async (trx) => {
            const settings = await BillingSettingsService.get(trx);
            const totals = computeTotals(input.lines, settings.taxRateBp);
            if (totals.total <= 0)
                throw new PlatformError(422, "E_EMPTY_TOTAL", "The invoice total must be above zero", { field: "lines" });
            if (input.kind === "setup") {
                const existing = await trx
                    .from("invoices")
                    .where("tenant_id", input.tenant_id)
                    .where("kind", "setup")
                    .whereNot("status", "void")
                    .first();
                if (existing) {
                    throw new PlatformError(409, "E_SETUP_EXISTS", "This shop already has a setup invoice", {
                        invoice_id: Number(existing.id),
                    });
                }
            }
            const sub = await trx.from("subscriptions").where("tenant_id", input.tenant_id).first();
            const rows = await trx
                .table("invoices")
                .insert({
                    tenant_id: input.tenant_id,
                    subscription_id: sub?.id ?? null,
                    kind: input.kind,
                    status: "draft",
                    subtotal: totals.subtotal,
                    discount_total: totals.discountTotal,
                    tax_total: totals.taxTotal,
                    total: totals.total,
                    due_at: input.due_at ?? null,
                    notes: input.notes ?? null,
                    internal_note: input.internal_note ?? null,
                    created_by_platform_user_id: actorOf(ctx),
                })
                .returning(["id"]);
            const id = Number(rows[0].id);
            await this.writeLines(trx, id, totals.lines);
            if (input.issue) await this.issueInTrx(trx, id, input.due_at);
            await PlatformAudit.record(
                ctx,
                {
                    action: input.issue ? "invoice.create_issue" : "invoice.create",
                    entityKind: "invoice",
                    entityId: id,
                    tenantId: input.tenant_id,
                    payload: { kind: input.kind, total: totals.total, lines: input.lines.length },
                },
                trx,
            );
            await BillingStateService.reconcile(trx, input.tenant_id, { today: this.todayOverride, settings });
            return id;
        });
    }

    async update(
        ctx: HttpContext,
        id: number,
        input: { lines?: LineInput[]; due_at?: string | null; notes?: string | null; internal_note?: string | null },
    ): Promise<void> {
        await admin().transaction(async (trx) => {
            const invoice = await this.lock(trx, id);
            if (invoice.status !== "draft")
                throw new PlatformError(409, "E_INVOICE_NOT_DRAFT", "Only a draft invoice can be changed");
            const patch: Record<string, unknown> = { updated_at: DateTime.utc().toSQL() };
            if (input.lines) {
                const settings = await BillingSettingsService.get(trx);
                const totals = computeTotals(input.lines, settings.taxRateBp);
                if (totals.total <= 0)
                    throw new PlatformError(422, "E_EMPTY_TOTAL", "The invoice total must be above zero", { field: "lines" });
                Object.assign(patch, {
                    subtotal: totals.subtotal,
                    discount_total: totals.discountTotal,
                    tax_total: totals.taxTotal,
                    total: totals.total,
                });
                await this.writeLines(trx, id, totals.lines);
            }
            if (input.due_at !== undefined) patch.due_at = input.due_at;
            if (input.notes !== undefined) patch.notes = input.notes;
            if (input.internal_note !== undefined) patch.internal_note = input.internal_note;
            await trx.from("invoices").where("id", id).update(patch);
            await PlatformAudit.record(
                ctx,
                {
                    action: "invoice.update",
                    entityKind: "invoice",
                    entityId: id,
                    tenantId: Number(invoice.tenant_id),
                    payload: input,
                },
                trx,
            );
        });
    }

    async destroy(ctx: HttpContext, id: number): Promise<void> {
        await admin().transaction(async (trx) => {
            const invoice = await this.lock(trx, id);
            if (invoice.status !== "draft")
                throw new PlatformError(409, "E_INVOICE_NOT_DRAFT", "Only a draft invoice can be deleted");
            await trx.from("invoices").where("id", id).delete();
            await PlatformAudit.record(
                ctx,
                { action: "invoice.delete", entityKind: "invoice", entityId: id, tenantId: Number(invoice.tenant_id) },
                trx,
            );
        });
    }

    async issue(ctx: HttpContext, id: number, dueAt?: string | null): Promise<void> {
        await admin().transaction(async (trx) => {
            const invoice = await this.lock(trx, id);
            if (invoice.status !== "draft")
                throw new PlatformError(409, "E_INVOICE_NOT_DRAFT", "Only a draft invoice can be issued");
            const number = await this.issueInTrx(trx, id, dueAt ?? toIsoDate(invoice.due_at));
            await PlatformAudit.record(
                ctx,
                {
                    action: "invoice.issue",
                    entityKind: "invoice",
                    entityId: id,
                    tenantId: Number(invoice.tenant_id),
                    payload: { number },
                },
                trx,
            );
            await BillingStateService.reconcile(trx, Number(invoice.tenant_id), { today: this.todayOverride });
        });
    }

    /** Void inside an existing transaction (archive's "void all open invoices"). Returns false when it can't be voided. */
    async voidInTrx(trx: TransactionClientContract, invoice: Record<string, any>, reason: string): Promise<boolean> {
        if (invoice.status !== "open" || Number(invoice.amount_paid) > 0) return false;
        await trx.from("invoices").where("id", invoice.id).update({
            status: "void",
            voided_at: DateTime.utc().toSQL(),
            void_reason: reason,
            updated_at: DateTime.utc().toSQL(),
        });
        return true;
    }

    async void(ctx: HttpContext, id: number, reason: string): Promise<void> {
        await admin().transaction(async (trx) => {
            const invoice = await this.lock(trx, id);
            if (invoice.status !== "open")
                throw new PlatformError(409, "E_INVOICE_NOT_OPEN", "Only an open invoice can be voided");
            if (Number(invoice.amount_paid) > 0) {
                throw new PlatformError(409, "E_INVOICE_HAS_PAYMENTS", "Reverse the payments before voiding this invoice");
            }
            await this.voidInTrx(trx, invoice, reason);
            await PlatformAudit.record(
                ctx,
                {
                    action: "invoice.void",
                    entityKind: "invoice",
                    entityId: id,
                    tenantId: Number(invoice.tenant_id),
                    payload: { reason },
                },
                trx,
            );
            await BillingStateService.reconcile(trx, Number(invoice.tenant_id), { today: this.todayOverride });
        });
    }

    async markUncollectible(ctx: HttpContext, id: number, reason: string): Promise<void> {
        await admin().transaction(async (trx) => {
            const invoice = await this.lock(trx, id);
            if (invoice.status !== "open")
                throw new PlatformError(409, "E_INVOICE_NOT_OPEN", "Only an open invoice can be written off");
            await trx
                .from("invoices")
                .where("id", id)
                .update({ status: "uncollectible", void_reason: reason, updated_at: DateTime.utc().toSQL() });
            await PlatformAudit.record(
                ctx,
                {
                    action: "invoice.mark_uncollectible",
                    entityKind: "invoice",
                    entityId: id,
                    tenantId: Number(invoice.tenant_id),
                    payload: { reason },
                },
                trx,
            );
            await BillingStateService.reconcile(trx, Number(invoice.tenant_id), { today: this.todayOverride });
        });
    }

    async reopen(ctx: HttpContext, id: number): Promise<void> {
        await admin().transaction(async (trx) => {
            const invoice = await this.lock(trx, id);
            if (invoice.status !== "uncollectible") {
                throw new PlatformError(409, "E_NOT_UNCOLLECTIBLE", "Only an uncollectible invoice can be reopened");
            }
            await trx
                .from("invoices")
                .where("id", id)
                .update({ status: "open", void_reason: null, updated_at: DateTime.utc().toSQL() });
            await PlatformAudit.record(
                ctx,
                { action: "invoice.reopen", entityKind: "invoice", entityId: id, tenantId: Number(invoice.tenant_id) },
                trx,
            );
            await BillingStateService.reconcile(trx, Number(invoice.tenant_id), { today: this.todayOverride });
        });
    }

    /**
     * Issue the plan invoice for the period starting `periodStart` (idempotent on
     * `sub:{id}:{periodStart}`). The period's plan / cycle / price come from `opts` (the renewal job
     * passes the pending plan when it applies) else the subscription. Free periods issue nothing.
     * Returns the new invoice id, or null when skipped or already issued.
     */
    async issueSubscriptionInvoice(
        trx: TransactionClientContract,
        sub: SubscriptionRow,
        periodStart: string,
        opts: { dueAt?: string; planId?: number; cycle?: "monthly" | "yearly"; actorId?: number | null } = {},
    ): Promise<number | null> {
        const planRow = await trx
            .from("plans")
            .where("id", opts.planId ?? sub.planId)
            .first();
        if (!planRow) return null;
        const plan = planFromRow(planRow);
        const cycle = opts.cycle ?? sub.billingCycle;
        const price = sub.priceOverride ?? planPrice(plan, cycle);
        if (price <= 0) return null;
        const settings = await BillingSettingsService.get(trx);
        const periodEnd = addCycle(periodStart, cycle);
        const totals = computeTotals(
            [
                {
                    kind: "plan",
                    description: `${plan.name} — ${cycle === "yearly" ? "سالانه" : "ماهانه"} (${jalali(periodStart)} تا ${jalali(periodEnd)})`,
                    quantity: 1,
                    unit_amount: price,
                    plan_id: plan.id,
                    period_start: periodStart,
                    period_end: periodEnd,
                },
            ],
            settings.taxRateBp,
        );
        const inserted = await trx.rawQuery(
            `INSERT INTO invoices (tenant_id, subscription_id, kind, status, subtotal, discount_total, tax_total, total,
                                   period_start, period_end, idempotency_key, created_by_platform_user_id)
             VALUES (:tenant, :sub, 'subscription', 'draft', :subtotal, :discount, :tax, :total, :start, :end, :key, :actor)
             ON CONFLICT (idempotency_key) DO NOTHING
             RETURNING id`,
            {
                tenant: sub.tenantId,
                sub: sub.id,
                subtotal: totals.subtotal,
                discount: totals.discountTotal,
                tax: totals.taxTotal,
                total: totals.total,
                start: periodStart,
                end: periodEnd,
                key: `sub:${sub.id}:${periodStart}`,
                actor: opts.actorId ?? null,
            } as unknown as Record<string, string | number>,
        );
        const row = inserted.rows[0];
        if (!row) return null;
        const id = Number(row.id);
        await this.writeLines(trx, id, totals.lines);
        await this.issueInTrx(trx, id, opts.dueAt ?? periodStart);
        await BillingStateService.reconcile(trx, sub.tenantId, { today: this.todayOverride });
        return id;
    }

    /** Issued setup-fee invoice created at provisioning (idempotent on `setup:{tenant_id}`). */
    async issueSetupInvoice(trx: TransactionClientContract, tenantId: number, amount: number, subscriptionId: number | null) {
        if (amount <= 0) return null;
        const settings = await BillingSettingsService.get(trx);
        const totals = computeTotals(
            [{ kind: "setup", description: "هزینهٔ راه‌اندازی فروشگاه", quantity: 1, unit_amount: amount }],
            settings.taxRateBp,
        );
        const inserted = await trx.rawQuery(
            `INSERT INTO invoices (tenant_id, subscription_id, kind, status, subtotal, discount_total, tax_total, total, idempotency_key)
             VALUES (:tenant, :sub, 'setup', 'draft', :subtotal, :discount, :tax, :total, :key)
             ON CONFLICT (idempotency_key) DO NOTHING
             RETURNING id`,
            {
                tenant: tenantId,
                sub: subscriptionId,
                subtotal: totals.subtotal,
                discount: totals.discountTotal,
                tax: totals.taxTotal,
                total: totals.total,
                key: `setup:${tenantId}`,
            } as unknown as Record<string, string | number>,
        );
        const row = inserted.rows[0];
        if (!row) return null;
        const id = Number(row.id);
        await this.writeLines(trx, id, totals.lines);
        await this.issueInTrx(trx, id);
        await BillingStateService.reconcile(trx, tenantId, { today: this.todayOverride });
        return id;
    }

    /**
     * Archive with "void open invoices": void every open invoice without payments; partly paid ones
     * stay open (a payment must be reversed first). Returns how many were voided / left.
     */
    async voidOpenForArchive(trx: TransactionClientContract, tenantId: number, reason: string) {
        const open = await trx.from("invoices").where("tenant_id", tenantId).where("status", "open").forUpdate();
        let voided = 0;
        for (const invoice of open) if (await this.voidInTrx(trx, invoice, reason)) voided += 1;
        await BillingStateService.reconcile(trx, tenantId, { today: this.todayOverride });
        return { voided, kept: open.length - voided };
    }
}
