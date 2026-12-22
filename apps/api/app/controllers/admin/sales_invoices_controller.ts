import type { HttpContext } from "@adonisjs/core/http";
import { escapeLike, searchTokens } from "@raayti/links";

import { salesInvoiceError } from "#exceptions/sales_invoice_error";
import SalesInvoice from "#models/sales_invoice";
import SalesInvoiceEvent from "#models/sales_invoice_event";
import type SalesInvoiceLine from "#models/sales_invoice_line";
import { refuseForGrant } from "#services/ai/field_refusals";
import { ActorDirectory } from "#services/members/actor_directory";
import { toLatinDigits } from "#services/messaging/phone";
import { sendPdf } from "#services/pdf/document_files";
import { addressWithRegion } from "#services/sales_invoices/address_region";
import { checkSalesInvoicePayment } from "#services/sales_invoices/check_payment";
import { customerMatch, customerPhone } from "#services/sales_invoices/customers";
import { type ContentSnapshot, storedContent } from "#services/sales_invoices/document_view";
import {
    createSalesInvoice,
    deleteSalesInvoice,
    duplicateSalesInvoice,
    findSalesInvoice,
    salesInvoiceLines,
    updateSalesInvoice,
} from "#services/sales_invoices/invoice_service";
import { paymentStates } from "#services/sales_invoices/payment_state";
import { salesInvoicePdf } from "#services/sales_invoices/pdf";
import {
    cancelSalesInvoice,
    lastSalesInvoiceSms,
    renewSalesInvoice,
    rotateSalesInvoiceLink,
    type SalesInvoiceSendOutcome,
    salesInvoiceLink,
    salesInvoiceSmsAvailable,
    salesInvoiceSmsPreview,
    sendSalesInvoice,
} from "#services/sales_invoices/sending";
import { versionEvent } from "#services/sales_invoices/versions";
import { hasOnlineGateway, lineWarnings, type SalesInvoiceWarning } from "#services/sales_invoices/warnings";
import { currentTenantId, currentTrx } from "#services/tenant_context";
import { adminSalesInvoicesView } from "#table_views/admin/sales_invoices";
import SalesInvoiceTransformer, {
    type SalesInvoiceActorRef,
    salesInvoiceEventView,
} from "#transformers/sales_invoice_transformer";
import {
    salesInvoiceCancelValidator,
    salesInvoiceCreateValidator,
    salesInvoiceCustomerMatchValidator,
    salesInvoiceEventsValidator,
    type SalesInvoiceListTab,
    salesInvoiceListValidator,
    salesInvoicePdfValidator,
    salesInvoiceRenewValidator,
    salesInvoiceSendValidator,
    salesInvoiceUpdateValidator,
} from "#validators/admin/sales_invoice_validator";

type InvoiceQuery = ReturnType<typeof SalesInvoice.query>;

/** The stored states behind each list tab. A document being paid stays in its tab (§6.2). */
function applyTab(query: InvoiceQuery, tab: SalesInvoiceListTab | undefined): void {
    switch (tab ?? "all") {
        case "draft":
            query.where("sales_invoices.status", "draft");
            break;
        case "open":
            query.where("sales_invoices.status", "open").where("sales_invoices.expires_at", ">", currentTrx().raw("now()"));
            break;
        case "expired":
            query.where("sales_invoices.status", "open").where("sales_invoices.expires_at", "<=", currentTrx().raw("now()"));
            break;
        case "paid":
            query.where("sales_invoices.status", "paid");
            break;
        case "cancelled":
            query.where("sales_invoices.status", "cancelled");
            break;
        case "all":
            break;
    }
}

/** A searched phone as the national digits a stored `+98…` number contains (`0912…` → `912…`). */
function phoneDigits(digits: string): string {
    if (digits.startsWith("0098")) return digits.slice(4);
    if (digits.startsWith("98") && digits.length > 10) return digits.slice(2);
    return digits.startsWith("0") ? digits.slice(1) : digits;
}

/**
 * `q`: a document number (Persian digits too), digits of the buyer's phone, or the buyer's name
 * (every word must match).
 */
function applySearch(query: InvoiceQuery, q: string | undefined): void {
    const text = toLatinDigits(q ?? "").trim();
    if (text === "") return;
    const compact = text.replace(/[\s\-()+]/g, "");
    query.where((scope) => {
        if (/^\d{1,18}$/.test(compact)) {
            scope.orWhere("sales_invoices.proforma_number", compact).orWhere("sales_invoices.invoice_number", compact);
            const national = phoneDigits(compact);
            if (national.length >= 4) scope.orWhereRaw("(sales_invoices.buyer->>'phone') LIKE ?", [`%${escapeLike(national)}%`]);
        }
        const tokens = searchTokens(text);
        if (tokens.length > 0) {
            scope.orWhere((words) => {
                for (const token of tokens) {
                    words.whereRaw(
                        "(coalesce(sales_invoices.buyer->>'first_name', '') || ' ' || coalesce(sales_invoices.buyer->>'last_name', '') || ' ' || coalesce(sales_invoices.buyer->>'company_name', '')) ILIKE ?",
                        [`%${escapeLike(token)}%`],
                    );
                }
            });
        }
    });
}

/** Member names for the documents' creators. */
async function creators(invoices: readonly SalesInvoice[]): Promise<Map<number, SalesInvoiceActorRef>> {
    const ids = invoices.flatMap((invoice) => (invoice.createdByUserId === null ? [] : [Number(invoice.createdByUserId)]));
    const labels = await ActorDirectory.labels(currentTenantId(), ids);
    return new Map([...labels].map(([id, label]) => [id, { id, name: label.label }]));
}

/**
 * The shop's sales invoices and proformas «فاکتورها» (`docs/invoices.md` §5.1): list, tab counts,
 * create, read, save, delete, duplicate, history and the customer match the editor's phone field
 * uses. Gated by `sales_invoices.manage` (staff and up). Never cached: a document is financial state.
 * The writes live in `#services/sales_invoices/invoice_service`.
 */
export default class SalesInvoicesController {
    /** The detail payload: rows, warnings, payment state and the creator's name. */
    private async detail(ctx: HttpContext, invoice: SalesInvoice, lines?: readonly SalesInvoiceLine[]) {
        const rows = lines ?? (await salesInvoiceLines(Number(invoice.id)));
        const now = new Date();
        const sendable = invoice.status === "draft" || invoice.status === "open";
        const [payments, names, warnings, online, sms, texting, smsPreview, address] = await Promise.all([
            paymentStates([invoice]),
            creators([invoice]),
            lineWarnings(storedContent(invoice, rows).lines),
            hasOnlineGateway(),
            lastSalesInvoiceSms([Number(invoice.id)]),
            sendable ? salesInvoiceSmsAvailable() : Promise.resolve(true),
            salesInvoiceSmsPreview(invoice, now),
            addressWithRegion(invoice.address, ctx.i18n.locale),
        ]);
        const all: SalesInvoiceWarning[] = [...warnings];
        if (!online) all.push({ code: "no_gateway" });
        if (!texting) all.push({ code: "sms_unavailable" });
        const payment = payments.get(Number(invoice.id))!;
        return new SalesInvoiceTransformer(invoice).forDetail({
            lines: rows,
            warnings: all,
            address,
            payment,
            createdBy: invoice.createdByUserId === null ? null : (names.get(Number(invoice.createdByUserId)) ?? null),
            now,
            lastSms: sms.get(Number(invoice.id)) ?? null,
            smsPreview: payment.settled ? null : smsPreview,
        });
    }

    /** The answer of send, renew and rotate (`SalesInvoiceSendResult`). */
    private async sendResult(ctx: HttpContext, outcome: SalesInvoiceSendOutcome) {
        return { data: await this.detail(ctx, outcome.invoice), link: outcome.link, sms: outcome.sms };
    }

    /** `GET /api/v1/admin/sales-invoices` — TableView list + `tab`, `q`. */
    async index(ctx: HttpContext) {
        const parsed = await salesInvoiceListValidator.validate(ctx.request.qs());
        const query = SalesInvoice.query();
        applyTab(query, parsed.tab);
        applySearch(query, parsed.q);
        const { data: rows, meta } = await adminSalesInvoicesView.run<SalesInvoice>(query, parsed);
        const [payments, names] = await Promise.all([paymentStates(rows), creators(rows)]);
        const now = new Date();
        return {
            data: rows.map((invoice) =>
                new SalesInvoiceTransformer(invoice).forList({
                    payment: payments.get(Number(invoice.id))!,
                    createdBy: invoice.createdByUserId === null ? null : (names.get(Number(invoice.createdByUserId)) ?? null),
                    now,
                }),
            ),
            meta,
        };
    }

    /**
     * `GET /api/v1/admin/sales-invoices/counts` — one count per tab, with the list's filters and search.
     * An AI grant may not search here: the counts are uncounted (`pii: none`), so `q` (buyer phone
     * digits or name) would tell it for free whether the shop billed a person (`docs/invoices.md` §5.5);
     * it searches through the list, which counts the rows it answers.
     */
    async counts(ctx: HttpContext) {
        const parsed = await salesInvoiceListValidator.validate(ctx.request.qs());
        if (parsed.q !== undefined && parsed.q.trim() !== "") {
            refuseForGrant(ctx, "q", "identity_oracle");
        }
        const query = SalesInvoice.query();
        applySearch(query, parsed.q);
        const trx = currentTrx();
        const row = (await adminSalesInvoicesView
            .applyFilters(query, parsed)
            .select(
                trx.raw("count(*) as all_count"),
                trx.raw("count(*) filter (where sales_invoices.status = 'draft') as draft_count"),
                trx.raw(
                    "count(*) filter (where sales_invoices.status = 'open' and sales_invoices.expires_at > now()) as open_count",
                ),
                trx.raw(
                    "count(*) filter (where sales_invoices.status = 'open' and sales_invoices.expires_at <= now()) as expired_count",
                ),
                trx.raw("count(*) filter (where sales_invoices.status = 'paid') as paid_count"),
                trx.raw("count(*) filter (where sales_invoices.status = 'cancelled') as cancelled_count"),
            )
            .pojo()
            .first()) as Record<string, string | number> | null;
        const count = (key: string) => Number(row?.[`${key}_count`] ?? 0);
        return {
            data: {
                all: count("all"),
                draft: count("draft"),
                open: count("open"),
                expired: count("expired"),
                paid: count("paid"),
                cancelled: count("cancelled"),
            },
        };
    }

    /** `POST /api/v1/admin/sales-invoices` — a new draft (201), or the row a repeated `client_ref` made (200). */
    async store(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(salesInvoiceCreateValidator);
        const { invoice, created } = await createSalesInvoice(ctx, payload);
        ctx.response.status(created ? 201 : 200);
        return { data: await this.detail(ctx, invoice) };
    }

    /** `GET /api/v1/admin/sales-invoices/customer-match?phone=` — who a typed mobile belongs to (read only). */
    async customerMatch(ctx: HttpContext) {
        const { phone } = await salesInvoiceCustomerMatchValidator.validate(ctx.request.qs());
        const e164 = customerPhone(phone);
        if (e164 === null) throw salesInvoiceError("E_SALES_INVOICE_PHONE_INVALID", { field: "phone" });
        return { data: { customer: await customerMatch(e164) } };
    }

    /** `GET /api/v1/admin/sales-invoices/{id}`. */
    async show(ctx: HttpContext) {
        const invoice = await findSalesInvoice(Number(ctx.params.id));
        return { data: await this.detail(ctx, invoice) };
    }

    /** `PUT /api/v1/admin/sales-invoices/{id}` — save; `changed: false` for a same-content save. */
    async update(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(salesInvoiceUpdateValidator);
        const { invoice, changed } = await updateSalesInvoice(ctx, Number(ctx.params.id), payload);
        return { data: await this.detail(ctx, invoice), changed };
    }

    /** `DELETE /api/v1/admin/sales-invoices/{id}` — drafts only. */
    async destroy(ctx: HttpContext) {
        await deleteSalesInvoice(ctx, Number(ctx.params.id));
        return ctx.response.noContent();
    }

    /** `POST /api/v1/admin/sales-invoices/{id}/duplicate` — a new draft copy (201). */
    async duplicate(ctx: HttpContext) {
        const copy = await duplicateSalesInvoice(ctx, Number(ctx.params.id));
        ctx.response.status(201);
        return { data: await this.detail(ctx, copy) };
    }

    /** `GET /api/v1/admin/sales-invoices/{id}/events` — the history, newest first, actors by name. */
    async events(ctx: HttpContext) {
        const invoice = await findSalesInvoice(Number(ctx.params.id));
        const { page = 1, limit = 50 } = await salesInvoiceEventsValidator.validate(ctx.request.qs());
        const paginator = await SalesInvoiceEvent.query()
            .where("invoice_id", Number(invoice.id))
            .orderBy("occurred_at", "desc")
            .orderBy("id", "desc")
            .paginate(page, limit);
        const rows = paginator.all();
        const labels = await ActorDirectory.labels(
            currentTenantId(),
            rows.flatMap((event) => (event.actorUserId === null ? [] : [Number(event.actorUserId)])),
        );
        const meta = paginator.getMeta();
        return {
            data: rows.map((event) =>
                salesInvoiceEventView(
                    event,
                    event.actorUserId === null ? null : (labels.get(Number(event.actorUserId))?.label ?? null),
                ),
            ),
            meta: { page: meta.currentPage, limit: meta.perPage, total: meta.total, lastPage: meta.lastPage },
        };
    }

    /**
     * `POST /api/v1/admin/sales-invoices/{id}/send` — the first send (link, window, number) or a
     * resend, optionally texting the link. Dashboard only.
     */
    async send(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(salesInvoiceSendValidator);
        return this.sendResult(ctx, await sendSalesInvoice(ctx, Number(ctx.params.id), payload));
    }

    /** `POST /api/v1/admin/sales-invoices/{id}/renew` — a new validity window, the same link. */
    async renew(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(salesInvoiceRenewValidator);
        return this.sendResult(ctx, await renewSalesInvoice(ctx, Number(ctx.params.id), payload));
    }

    /** `POST /api/v1/admin/sales-invoices/{id}/rotate-link` — a new link; the old one stops working. */
    async rotateLink(ctx: HttpContext) {
        return this.sendResult(ctx, await rotateSalesInvoiceLink(ctx, Number(ctx.params.id)));
    }

    /** `POST /api/v1/admin/sales-invoices/{id}/cancel` — withdraw an open document. */
    async cancel(ctx: HttpContext) {
        const { reason } = await ctx.request.validateUsing(salesInvoiceCancelValidator);
        const invoice = await cancelSalesInvoice(ctx, Number(ctx.params.id), reason?.trim() ? reason.trim() : null);
        return { data: await this.detail(ctx, invoice) };
    }

    /**
     * `POST /api/v1/admin/sales-invoices/{id}/check-payment` — «بررسی پرداخت»: asks the gateway now
     * about the payment in progress instead of waiting for the reconcile job.
     */
    async checkPayment(ctx: HttpContext) {
        return { data: await this.detail(ctx, await checkSalesInvoicePayment(ctx, Number(ctx.params.id))) };
    }

    /** `GET /api/v1/admin/sales-invoices/{id}/link` — the link and share texts again. Never cached. */
    async link(ctx: HttpContext) {
        return { data: await salesInvoiceLink(Number(ctx.params.id)) };
    }

    /**
     * `GET /api/v1/admin/sales-invoices/{id}/pdf` — the printed document, a draft included (watermarked).
     * `?version=` prints an earlier version as the customer saw it. Dashboard only.
     */
    async pdf(ctx: HttpContext) {
        const { version, template } = await salesInvoicePdfValidator.validate(ctx.request.qs());
        const invoice = await findSalesInvoice(Number(ctx.params.id));
        const pdf = await salesInvoicePdf(invoice, {
            audience: "dashboard",
            requestId: ctx.request.id() ?? "",
            version,
            template,
        });
        ctx.response.header("Content-Disposition", `inline; filename="${pdf.filename}"`);
        return sendPdf(ctx, pdf.body);
    }

    /** `GET /api/v1/admin/sales-invoices/{id}/versions/{version}` — one version as the customer could see it. */
    async version(ctx: HttpContext) {
        const invoice = await findSalesInvoice(Number(ctx.params.id));
        const version = Number(ctx.params.version);
        const event = await versionEvent(Number(invoice.id), version);
        const snapshot = (event?.payload as { snapshot?: ContentSnapshot } | undefined)?.snapshot;
        if (!event || !snapshot) throw salesInvoiceError("E_SALES_INVOICE_NOT_FOUND", { version });
        const address = await addressWithRegion(snapshot.address, ctx.i18n.locale);
        return { data: { ...snapshot, address, version, recorded_at: event.occurredAt.toISO() } };
    }
}
