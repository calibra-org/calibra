import type { HttpContext } from "@adonisjs/core/http";
import db from "@adonisjs/lucid/services/db";
import vine from "@vinejs/vine";

import { PlatformError } from "#exceptions/platform_error";
import Invoice from "#models/invoice";
import { addDays, billingToday } from "#services/platform/billing_dates";
import { BillingNotifier } from "#services/platform/billing_notifier";
import { type BillingSettings, BillingSettingsService } from "#services/platform/billing_settings_service";
import { InvoicePresenter } from "#services/platform/invoice_presenter";
import { InvoiceService } from "#services/platform/invoice_service";
import { PlatformAudit } from "#services/platform/platform_audit";
import { platformInvoicesView } from "#table_views/platform/invoices";
import {
    createInvoiceValidator,
    issueInvoiceValidator,
    reasonValidator,
    updateInvoiceValidator,
} from "#validators/platform/invoice_validator";

const TABS = ["all", "draft", "open", "overdue", "flagged", "paid", "void"] as const;
type Tab = (typeof TABS)[number];

const invoicesListValidator = platformInvoicesView.compileStrict({
    extras: {
        q: vine.string().trim().maxLength(120).optional(),
        tab: vine.enum(TABS).optional(),
    },
});

function admin() {
    return db.connection("postgres_admin");
}

/** Narrow by shop (per-shop list) and free text: invoice number, shop name or slug. */
function scope(builder: any, q: string | undefined, tenantId: number | null) {
    builder.whereIn("tenant_id", (sub: any) => sub.from("tenants").select("id").whereNull("deleted_at"));
    if (tenantId !== null) builder.where("tenant_id", tenantId);
    if (q) {
        builder.where((b: any) =>
            b.whereILike("number", `%${q}%`).orWhereIn("tenant_id", (sub: any) =>
                sub
                    .from("tenants")
                    .select("id")
                    .where((t: any) => t.whereILike("slug", `%${q}%`).orWhereILike("name", `%${q}%`)),
            ),
        );
    }
}

/** Derived-state tabs: `overdue` = open and past due (grace included), `flagged` = past the suspension threshold. */
function applyTab(builder: any, tab: Tab, today: string, settings: BillingSettings) {
    if (tab === "draft" || tab === "open" || tab === "paid" || tab === "void") builder.where("status", tab);
    if (tab === "overdue") builder.where("status", "open").where("due_at", "<", today);
    if (tab === "flagged")
        builder.where("status", "open").where("due_at", "<=", addDays(today, -settings.suspensionThresholdDays));
}

/**
 * Invoices: billing-hub list, per-shop list, detail, and the draft → open → paid / void /
 * uncollectible lifecycle. Thin — rules live in `InvoiceService`; every mutation audits and
 * reconciles the shop's billing state.
 */
export default class PlatformInvoicesController {
    async index(ctx: HttpContext) {
        return this.list(ctx, null);
    }

    async tenantIndex(ctx: HttpContext) {
        const id = Number(ctx.params.id);
        const tenant = await admin().from("tenants").where("id", id).whereNull("deleted_at").first();
        if (!tenant) throw new PlatformError(404, "E_TENANT_NOT_FOUND", "Tenant not found");
        return this.list(ctx, id);
    }

    private async list(ctx: HttpContext, tenantId: number | null) {
        const parsed = await invoicesListValidator.validate(ctx.request.qs());
        const { q: rawQ, tab = "all" } = parsed as { q?: string; tab?: Tab };
        const q = rawQ?.trim() || undefined;
        const settings = await BillingSettingsService.get();
        const today = billingToday(settings.timezone);

        const builder = Invoice.query({ client: admin() });
        scope(builder, q, tenantId);
        applyTab(builder, tab, today, settings);
        const { data, meta } = await platformInvoicesView.run(builder, parsed);
        const items = await InvoicePresenter.list((data as Invoice[]).map((i) => Number(i.id)));

        const flaggedBefore = addDays(today, -settings.suspensionThresholdDays);
        const countsQuery = admin().from("invoices");
        scope(countsQuery, q, tenantId);
        const row = await countsQuery
            .select(
                admin().raw("COUNT(*)::int AS all"),
                admin().raw("COUNT(*) FILTER (WHERE status = 'draft')::int AS draft"),
                admin().raw("COUNT(*) FILTER (WHERE status = 'open')::int AS open"),
                admin().raw("COUNT(*) FILTER (WHERE status = 'open' AND due_at < ?)::int AS overdue", [today]),
                admin().raw("COUNT(*) FILTER (WHERE status = 'open' AND due_at <= ?)::int AS flagged", [flaggedBefore]),
                admin().raw("COUNT(*) FILTER (WHERE status = 'paid')::int AS paid"),
                admin().raw("COUNT(*) FILTER (WHERE status = 'void')::int AS void"),
                admin().raw("COALESCE(SUM(amount_due) FILTER (WHERE status = 'open'), 0)::bigint AS open_total"),
                admin().raw(
                    "COALESCE(SUM(amount_due) FILTER (WHERE status = 'open' AND due_at < ?), 0)::bigint AS overdue_total",
                    [today],
                ),
            )
            .first();
        const n = (key: string) => Number(row?.[key] ?? 0);
        return {
            data: items,
            meta: {
                ...meta,
                tab_counts: {
                    all: n("all"),
                    draft: n("draft"),
                    open: n("open"),
                    overdue: n("overdue"),
                    flagged: n("flagged"),
                    paid: n("paid"),
                    void: n("void"),
                },
                totals: { open: n("open_total"), overdue: n("overdue_total") },
            },
        };
    }

    async show(ctx: HttpContext) {
        return { data: await InvoicePresenter.detail(Number(ctx.params.id)) };
    }

    async store(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(createInvoiceValidator);
        const id = await new InvoiceService().create(ctx, payload);
        ctx.response.status(201);
        return { data: await InvoicePresenter.detail(id) };
    }

    async update(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(updateInvoiceValidator);
        const id = Number(ctx.params.id);
        await new InvoiceService().update(ctx, id, payload);
        return { data: await InvoicePresenter.detail(id) };
    }

    async destroy(ctx: HttpContext) {
        await new InvoiceService().destroy(ctx, Number(ctx.params.id));
        return { data: { deleted: true as const } };
    }

    async issue(ctx: HttpContext) {
        const { due_at: dueAt } = await ctx.request.validateUsing(issueInvoiceValidator);
        const id = Number(ctx.params.id);
        await new InvoiceService().issue(ctx, id, dueAt);
        return { data: await InvoicePresenter.detail(id) };
    }

    async void(ctx: HttpContext) {
        const { reason } = await ctx.request.validateUsing(reasonValidator);
        const id = Number(ctx.params.id);
        await new InvoiceService().void(ctx, id, reason);
        return { data: await InvoicePresenter.detail(id) };
    }

    async markUncollectible(ctx: HttpContext) {
        const { reason } = await ctx.request.validateUsing(reasonValidator);
        const id = Number(ctx.params.id);
        await new InvoiceService().markUncollectible(ctx, id, reason);
        return { data: await InvoicePresenter.detail(id) };
    }

    /** Manual reminder (one per hour per invoice). Gating outcomes are logged on the invoice. */
    async sendReminder(ctx: HttpContext) {
        const id = Number(ctx.params.id);
        const outcome = await new BillingNotifier().manualRemind(id);
        const invoice = await admin().from("invoices").where("id", id).select("tenant_id").first();
        await PlatformAudit.record(ctx, {
            action: "invoice.send_reminder",
            entityKind: "invoice",
            entityId: id,
            tenantId: Number(invoice.tenant_id),
            payload: { outcome },
        });
        return { data: await InvoicePresenter.detail(id) };
    }

    async reopen(ctx: HttpContext) {
        const id = Number(ctx.params.id);
        await new InvoiceService().reopen(ctx, id);
        return { data: await InvoicePresenter.detail(id) };
    }
}
