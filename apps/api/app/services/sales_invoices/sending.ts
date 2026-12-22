import type { HttpContext } from "@adonisjs/core/http";
import { DateTime } from "luxon";

import { salesInvoiceError } from "#exceptions/sales_invoice_error";
import MessageDelivery from "#models/message_delivery";
import type SalesInvoice from "#models/sales_invoice";
import SalesInvoiceEvent from "#models/sales_invoice_event";
import { recordAudit } from "#services/admin_audit_log_service";
import { CacheInvalidation } from "#services/cache_invalidation";
import { resolveCurrencyConfig, toMoneyFormatConfig } from "#services/currency_config_service";
import type { MessageType } from "#services/messaging/contracts";
import { messagingService } from "#services/messaging/messaging_service";
import { maskRecipient, normalizeIranianMobile } from "#services/messaging/phone";
import { shopIdentity } from "#services/messaging/shop_urls";
import { resolveSmsAccount } from "#services/messaging/sms_account";
import { formatMoney } from "#services/money";
import nationalIdService from "#services/national_id_service";
import { customerPhone, resolveSalesInvoiceCustomer } from "#services/sales_invoices/customers";
import { contentSnapshot, storedComputation, storedContent } from "#services/sales_invoices/document_view";
import { type InvoiceAction, transition } from "#services/sales_invoices/invoice_rules";
import {
    auditPayload,
    findSalesInvoice,
    ruleState,
    salesInvoiceLines,
    snapshotPayload,
    writeEvent,
    writerOf,
} from "#services/sales_invoices/invoice_service";
import { readSalesInvoiceSettings } from "#services/sales_invoices/invoice_settings";
import {
    mintLinkToken,
    revealLinkToken,
    SALES_INVOICE_TOKEN_LENGTH,
    salesInvoiceLinkUrl,
    salesInvoiceOrigin,
} from "#services/sales_invoices/links";
import { paymentStates } from "#services/sales_invoices/payment_state";
import { consumeSendBudget } from "#services/sales_invoices/sending_limits";
import {
    salesInvoiceSentSms,
    salesInvoiceShareMessage,
    type SalesInvoiceTextInput,
    type ShareLocale,
    type ShareUrls,
    shareUrls,
    type SmsLength,
    smsLength,
} from "#services/sales_invoices/share_texts";
import { lineWarnings, UNAVAILABLE_LINE_WARNINGS } from "#services/sales_invoices/warnings";
import { currentTenantId, currentTrx } from "#services/tenant_context";
import { nextNumber } from "#services/tenant_numbering_service";
import type { SalesInvoiceRenewPayload, SalesInvoiceSendPayload } from "#validators/admin/sales_invoice_validator";

/**
 * Sending a document and managing its link (`docs/invoices.md` §2.2, §2.5, §5.1, §9): the first send
 * and a resend, renew, rotate, cancel and reading the link back. The status moves only through
 * `invoice_rules#transition`; every write runs on the request transaction and is audited. The SMS
 * goes through the messaging engine with the link in the encrypted secret, so it is queued with the
 * transaction and sent only after commit. The link and the share texts appear only in these
 * dashboard-only answers, never in a document read (an AI app can read documents, and the link is a
 * payable credential).
 */

/** `message_deliveries.entity_kind` of a document's SMS. */
export const SALES_INVOICE_ENTITY_KIND = "sales_invoice";

/** The link with what the share row needs (`SalesInvoiceLink`). */
export interface SalesInvoiceLinkView {
    url: string;
    expires_at: string | null;
    share: SalesInvoiceShareTexts;
}

/** `SalesInvoiceShareTexts`: the message, its SMS length, and the deep links. */
export interface SalesInvoiceShareTexts extends ShareUrls {
    message: string;
    sms: { text: string } & SmsLength;
}

/** `SalesInvoiceSmsResult`: the queued delivery, or why no SMS went out. */
export type SalesInvoiceSmsResult =
    | { status: string; delivery_id: number }
    | { status: "skipped"; reason: "not_requested" | "duplicate" | "no_recipient" }
    | { status: "unavailable"; reason: "no_sms_route" };

/** What send, renew and rotate answer besides the document. */
export interface SalesInvoiceSendOutcome {
    invoice: SalesInvoice;
    link: SalesInvoiceLinkView | null;
    sms: SalesInvoiceSmsResult;
}

/** The latest SMS of a document (`last_sms`), recipient masked. */
export interface SalesInvoiceLastSms {
    id: number;
    type: string;
    status: string;
    recipient: string;
    error_code: string | null;
    scheduled_for: string | null;
    sent_at: string | null;
    delivered_at: string | null;
    failed_at: string | null;
    created_at: string | null;
}

/** Whether the shop can text at all: its own SMS account, or a platform driver other than `log`. */
export async function salesInvoiceSmsAvailable(): Promise<boolean> {
    return (await resolveSmsAccount()).driver !== "log";
}

/** The document number its kind prints: the invoice number of an invoice, else the proforma number. */
export function documentNumber(invoice: SalesInvoice): number | null {
    const number = invoice.kind === "invoice" ? invoice.invoiceNumber : invoice.proformaNumber;
    return number === null ? null : Number(number);
}

/** The shop's language for texts the customer reads. */
function shopLocale(primaryLocale: string): ShareLocale {
    return primaryLocale.slice(0, 2).toLowerCase() === "en" ? "en" : "fa";
}

/**
 * The grand total with the shop's currency label, as order SMS print it. `locale: "fa"` writes it in
 * Persian digits, for text read inside a Persian sentence (the dashboard bell).
 */
export async function formattedTotal(invoice: SalesInvoice, options: { locale?: ShareLocale } = {}): Promise<string> {
    return formatMoney(Number(invoice.grandTotal), toMoneyFormatConfig(await resolveCurrencyConfig()), options);
}

/** The shop's own language, for a text stored once and shown in the dashboard. */
export async function shopTextLocale(): Promise<ShareLocale> {
    return shopLocale((await shopIdentity(currentTenantId())).primaryLocale);
}

/** Everything a document's texts name, for `link` on `origin`. */
async function textInput(invoice: SalesInvoice, link: string, deadlineAt: string): Promise<SalesInvoiceTextInput> {
    const shop = await shopIdentity(currentTenantId());
    return {
        locale: shopLocale(shop.primaryLocale),
        shopName: shop.name,
        kind: invoice.kind,
        number: documentNumber(invoice) ?? "",
        total: await formattedTotal(invoice),
        deadlineAt,
        link,
    };
}

/** The link view of a revealed token. */
async function linkView(invoice: SalesInvoice, token: string): Promise<SalesInvoiceLinkView> {
    const url = salesInvoiceLinkUrl(await salesInvoiceOrigin(), token);
    const input = await textInput(invoice, url, invoice.expiresAt?.toISO() ?? "");
    const message = salesInvoiceShareMessage({ ...input, firstName: invoice.buyer?.first_name ?? null });
    const sms = salesInvoiceSentSms(input);
    return {
        url,
        expires_at: invoice.expiresAt?.toISO() ?? null,
        share: { message, sms: { text: sms, ...smsLength(sms) }, ...shareUrls(message, url, invoice.buyer?.phone ?? null) },
    };
}

/**
 * The link SMS the send sheet previews (`sms_preview`): the exact text with a placeholder token of the
 * real length, so the character and part counts are what the customer receives. `exact` is false when
 * the number is a stand-in too (a direct invoice is numbered at its first send). `null` once nothing
 * can be sent any more.
 */
export async function salesInvoiceSmsPreview(
    invoice: SalesInvoice,
    now: Date,
): Promise<({ text: string; exact: boolean } & SmsLength) | null> {
    if (invoice.status === "paid" || invoice.status === "cancelled") return null;
    const number = documentNumber(invoice);
    const deadline =
        invoice.status === "open" && invoice.expiresAt
            ? (invoice.expiresAt.toISO() ?? "")
            : new Date(now.getTime() + invoice.validityHours * 3_600_000).toISOString();
    const url = salesInvoiceLinkUrl(await salesInvoiceOrigin(), "x".repeat(SALES_INVOICE_TOKEN_LENGTH));
    const input = await textInput(invoice, url, deadline);
    const text = salesInvoiceSentSms({ ...input, number: number ?? "1000" });
    return { text, exact: number !== null, ...smsLength(text) };
}

/** The latest SMS of each document, keyed by id (one query). */
export async function lastSalesInvoiceSms(invoiceIds: readonly number[]): Promise<Map<number, SalesInvoiceLastSms>> {
    const out = new Map<number, SalesInvoiceLastSms>();
    if (invoiceIds.length === 0) return out;
    const rows = await MessageDelivery.query()
        .where("entity_kind", SALES_INVOICE_ENTITY_KIND)
        .whereIn("entity_id", [...invoiceIds])
        .where("channel", "sms")
        .orderBy("id", "desc");
    const iso = (value: DateTime | null | undefined) => (value ? value.toISO() : null);
    for (const row of rows) {
        const id = Number(row.entityId);
        if (out.has(id)) continue;
        out.set(id, {
            id: Number(row.id),
            type: row.type,
            status: row.status,
            recipient: maskRecipient(row.recipient),
            error_code: row.errorCode,
            scheduled_for: iso(row.scheduledFor),
            sent_at: iso(row.sentAt),
            delivered_at: iso(row.deliveredAt),
            failed_at: iso(row.failedAt),
            created_at: iso(row.createdAt),
        });
    }
    return out;
}

/** Applies the transition table with the document's payment state, or throws its refusal (`meta` beside it). */
async function permit(invoice: SalesInvoice, action: InvoiceAction, now: DateTime, meta: Record<string, unknown> = {}) {
    const { paying, settled } = (await paymentStates([invoice])).get(Number(invoice.id))!;
    const result = transition(ruleState(invoice, settled), action, now.toJSDate(), paying);
    if (!result.ok) throw salesInvoiceError(result.error, result.error === "E_SALES_INVOICE_LINE_UNAVAILABLE" ? meta : {});
    return result.effects;
}

/** A second press this soon after a text to the same number is a double click or a retried request. */
const REPEAT_TEXT_WINDOW_MS = 10_000;

/** Events that text the link or change what the text would say. */
const TEXT_EVENT_TYPES = ["sent", "resent", "renewed", "updated", "link_rotated"] as const;

/**
 * Whether the same link was texted to `to` seconds ago and nothing changed since. Read under the
 * document's row lock, so of two concurrent requests the second sees the first one's event. A text
 * that failed or was held back by the hourly cap may be tried again at once.
 */
async function textedJustNow(
    invoice: SalesInvoice,
    to: string,
    now: DateTime,
    matches: (event: SalesInvoiceEvent) => boolean = () => true,
): Promise<boolean> {
    if (invoice.smsRecipient !== to) return false;
    const event = await SalesInvoiceEvent.query()
        .where("invoice_id", Number(invoice.id))
        .whereIn("type", [...TEXT_EVENT_TYPES])
        .orderBy("id", "desc")
        .first();
    if (!event || (event.payload as { sms?: unknown }).sms !== "queued" || !matches(event)) return false;
    if (now.toMillis() - event.occurredAt.toMillis() >= REPEAT_TEXT_WINDOW_MS) return false;
    const last = (await lastSalesInvoiceSms([Number(invoice.id)])).get(Number(invoice.id));
    return last !== undefined && last.status !== "failed" && last.status !== "suppressed";
}

/** The outcome as history and audit record it: `queued`, `suppressed`, `unavailable`, or why it was skipped. */
function smsOutcome(sms: SalesInvoiceSmsResult): string {
    return "delivery_id" in sms || sms.status === "unavailable" ? sms.status : sms.reason;
}

/** The outcome plus the number the SMS went to (masked), `null` when none went out. */
export function smsNote(sms: SalesInvoiceSmsResult, to: string | null) {
    const outcome = smsOutcome(sms);
    return {
        sms: outcome,
        recipient: outcome === "queued" && to !== null ? maskRecipient(normalizeIranianMobile(to) ?? to) : null,
    };
}

/**
 * Queues a link SMS (`sales_invoice_sent`, or the sweep's `sales_invoice_reminder`) to `to` (E.164) on the request transaction. Called
 * before the document, its event and the audit are written, so they record what really happened.
 */
export async function queueLinkSms(
    invoice: SalesInvoice,
    to: string,
    link: string,
    type: MessageType,
    key: string,
): Promise<SalesInvoiceSmsResult> {
    if (!(await salesInvoiceSmsAvailable())) return { status: "unavailable", reason: "no_sms_route" };
    const deliveries = await messagingService.enqueue({
        type,
        to: { phone: to },
        channels: ["sms"],
        params: {
            kind: invoice.kind,
            number: documentNumber(invoice) ?? "",
            total: await formattedTotal(invoice),
            deadline_at: invoice.expiresAt?.toISO() ?? "",
        },
        secret: { link },
        idempotencyKey: key,
        entity: { kind: SALES_INVOICE_ENTITY_KIND, id: Number(invoice.id) },
    });
    const delivery = deliveries[0];
    if (!delivery) return { status: "skipped", reason: "duplicate" };
    return { status: delivery.status, delivery_id: Number(delivery.id) };
}

/** The send moment as the idempotency key's suffix (§9.1). */
function sendKey(invoice: SalesInvoice, at: DateTime): string {
    return `sales_invoice:${invoice.id}:send:${at.toMillis()}`;
}

/**
 * The buyer's legal ids written onto the customer's Iranian profile (`customer_iran_profiles`) on a
 * first send, when the member kept «ذخیره در پروفایل مشتری» on (§5.1). Only well-formed values are
 * written, each over the stored one; a field the buyer left blank keeps the profile's value. A national
 * code must pass its check digit, as on the shopper's own profile form: a digit mistyped on a call
 * never replaces a valid stored id (the document keeps the value as typed).
 */
async function saveBuyerProfile(invoice: SalesInvoice): Promise<void> {
    if (invoice.customerId === null) return;
    const buyer = invoice.buyer ?? {};
    const company = buyer.kind === "company";
    const nationalId = !company && nationalIdService.validate(buyer.national_code) ? buyer.national_code! : null;
    const corporateId = company && /^\d{11}$/.test(buyer.company_national_id ?? "") ? buyer.company_national_id! : null;
    const economicCode = company && /^\d{1,20}$/.test(buyer.economic_code ?? "") ? buyer.economic_code! : null;
    const companyName = company && buyer.company_name ? [...buyer.company_name].slice(0, 200).join("") : null;
    if (nationalId === null && corporateId === null && economicCode === null && companyName === null) return;
    const trx = currentTrx();
    const keep = (column: string) => trx.raw(`coalesce(EXCLUDED.${column}, customer_iran_profiles.${column})`);
    await trx
        .table("customer_iran_profiles")
        .insert({
            tenant_id: Number(currentTenantId()),
            customer_id: Number(invoice.customerId),
            national_id: nationalId,
            corporate_national_id: corporateId,
            economic_code: economicCode,
            legal_company_name_fa: companyName,
        })
        .onConflict("customer_id")
        .merge({
            national_id: keep("national_id"),
            corporate_national_id: keep("corporate_national_id"),
            economic_code: keep("economic_code"),
            legal_company_name_fa: keep("legal_company_name_fa"),
            updated_at: trx.raw("now()"),
        });
    await CacheInvalidation.customerChanged(currentTenantId(), invoice.customerId);
}

/**
 * `POST /admin/sales-invoices/{id}/send` (§2.2 "draft → send", "open → resend"). A first send needs a
 * buyer mobile, rows, a total above zero and no unavailable product row; it finds or creates the
 * customer, mints the link, starts the validity window, snapshots the seller and numbers a direct
 * invoice, and records the version-1 snapshot. A resend refreshes the seller and `last_sent_at`. With
 * `sms`, the link is texted to `phone` (default the buyer's mobile), which becomes `sms_recipient` when
 * the SMS is really queued. A repeat within seconds to the same number answers the same link with
 * `skipped` / `duplicate` and writes nothing.
 */
export async function sendSalesInvoice(
    ctx: HttpContext,
    id: number,
    payload: SalesInvoiceSendPayload,
): Promise<SalesInvoiceSendOutcome> {
    const trx = currentTrx();
    const writer = writerOf(ctx);
    const invoice = await findSalesInvoice(id, { forUpdate: true });
    const lines = await salesInvoiceLines(Number(invoice.id));
    const content = storedContent(invoice, lines);

    const typed = payload.phone === undefined || payload.phone === null || payload.phone.trim() === "" ? null : payload.phone;
    const recipient = typed === null ? null : customerPhone(typed);
    if (typed !== null && recipient === null) throw salesInvoiceError("E_SALES_INVOICE_PHONE_INVALID", { field: "phone" });

    const warnings = await lineWarnings(content.lines);
    const unavailableCodes: ReadonlySet<string> = UNAVAILABLE_LINE_WARNINGS;
    const unavailable = [
        ...new Set(
            warnings.flatMap((warning) =>
                unavailableCodes.has(warning.code) && warning.line !== undefined ? [warning.line] : [],
            ),
        ),
    ];
    const buyerPhone = customerPhone(invoice.buyer?.phone ?? null);
    const now = DateTime.utc();
    const firstSend = invoice.status === "draft";
    const effects = await permit(
        invoice,
        {
            type: "send",
            readiness: {
                lineCount: lines.length,
                grandTotal: Number(invoice.grandTotal),
                hasValidPhone: buyerPhone !== null,
                unavailableLines: unavailable.length,
            },
        },
        now,
        { lines: unavailable },
    );
    const to = recipient ?? buyerPhone!;

    let token: string | null;
    if (effects.mintToken) {
        const minted = mintLinkToken();
        invoice.tokenHash = minted.hash;
        invoice.tokenCiphertext = minted.ciphertext;
        token = minted.token;
    } else {
        token = revealLinkToken(invoice.tokenCiphertext);
        if (token === null && payload.sms) throw salesInvoiceError("E_SALES_INVOICE_LINK_UNAVAILABLE");
    }
    if (!firstSend && payload.sms && (await textedJustNow(invoice, to, now))) {
        return { invoice, link: await linkView(invoice, token!), sms: { status: "skipped", reason: "duplicate" } };
    }
    await consumeSendBudget(ctx, Number(invoice.id));

    if (effects.resolveCustomer && invoice.customerId === null && buyerPhone !== null) {
        const resolved = await resolveSalesInvoiceCustomer({
            phone: buyerPhone,
            firstName: invoice.buyer?.first_name ?? null,
            lastName: invoice.buyer?.last_name ?? null,
            currentCustomerId: null,
            createdHere: false,
            sent: false,
        });
        invoice.customerId = Number(resolved.customer.id);
        invoice.customerCreatedHere = resolved.createdHere;
    }
    if (firstSend && payload.validity_hours !== undefined) invoice.validityHours = payload.validity_hours;
    if (effects.startWindow) {
        invoice.windowStartedAt = now;
        invoice.expiresAt = now.plus({ hours: invoice.validityHours });
        invoice.reminderSentAt = null;
    }
    if (effects.snapshotSeller) invoice.seller = (await readSalesInvoiceSettings()).seller;
    if (effects.allocateInvoiceNumber) invoice.invoiceNumber = await nextNumber("sales_invoice");
    const link = token === null ? null : await linkView(invoice, token);
    const sms: SalesInvoiceSmsResult = payload.sms
        ? await queueLinkSms(invoice, to, link!.url, "sales_invoice_sent", sendKey(invoice, now))
        : { status: "skipped", reason: "not_requested" };
    const note = smsNote(sms, to);
    if (note.sms === "queued") invoice.smsRecipient = to;
    invoice.status = effects.to;
    invoice.sentAt = invoice.sentAt ?? now;
    invoice.lastSentAt = now;
    invoice.updatedByUserId = writer.userId;
    invoice.useTransaction(trx);
    await invoice.save();

    for (const type of effects.events) {
        const eventPayload =
            type === "sent"
                ? { snapshot: snapshotPayload(invoice, contentSnapshot(content, storedComputation(invoice, lines))), ...note }
                : note;
        await writeEvent(invoice, type, writer, eventPayload, trx);
    }
    if (firstSend && payload.save_buyer_profile !== false) await saveBuyerProfile(invoice);
    await recordAudit({
        ctx,
        action: firstSend ? "sales_invoice.send" : "sales_invoice.resend",
        entityKind: "sales_invoice",
        entityId: invoice.id,
        payload: auditPayload(invoice, { sms: note.sms }),
        trx,
    });
    return { invoice, link, sms };
}

/**
 * `POST /admin/sales-invoices/{id}/renew` (§2.2): a new validity window from now, an expired document
 * included; the reminder may come again. The token stays, so the SMS the customer holds works again.
 * With `sms`, the link is texted to the last SMS recipient (else the buyer's mobile). The same renewal
 * repeated within seconds of its text answers `skipped` / `duplicate` and writes nothing.
 */
export async function renewSalesInvoice(
    ctx: HttpContext,
    id: number,
    payload: SalesInvoiceRenewPayload,
): Promise<SalesInvoiceSendOutcome> {
    const trx = currentTrx();
    const writer = writerOf(ctx);
    const invoice = await findSalesInvoice(id, { forUpdate: true });
    const now = DateTime.utc();
    const effects = await permit(invoice, { type: "renew" }, now);
    const token = revealLinkToken(invoice.tokenCiphertext);
    if (token === null && payload.sms) throw salesInvoiceError("E_SALES_INVOICE_LINK_UNAVAILABLE");
    const to = invoice.smsRecipient ?? customerPhone(invoice.buyer?.phone ?? null);
    const sameRenewal = (event: SalesInvoiceEvent) =>
        event.type === "renewed" && (event.payload as { validity_hours?: unknown }).validity_hours === payload.validity_hours;
    if (payload.sms && to !== null && (await textedJustNow(invoice, to, now, sameRenewal))) {
        return { invoice, link: await linkView(invoice, token!), sms: { status: "skipped", reason: "duplicate" } };
    }
    await consumeSendBudget(ctx, Number(invoice.id));

    invoice.validityHours = payload.validity_hours;
    invoice.windowStartedAt = now;
    invoice.expiresAt = now.plus({ hours: payload.validity_hours });
    invoice.reminderSentAt = null;
    const link = token === null ? null : await linkView(invoice, token);
    let sms: SalesInvoiceSmsResult = { status: "skipped", reason: "not_requested" };
    if (payload.sms) {
        sms =
            to === null
                ? { status: "skipped", reason: "no_recipient" }
                : await queueLinkSms(invoice, to, link!.url, "sales_invoice_sent", sendKey(invoice, now));
    }
    const note = smsNote(sms, to);
    if (note.sms === "queued") {
        invoice.smsRecipient = to;
        invoice.lastSentAt = now;
    }
    invoice.updatedByUserId = writer.userId;
    invoice.useTransaction(trx);
    await invoice.save();
    for (const type of effects.events) {
        await writeEvent(invoice, type, writer, { validity_hours: payload.validity_hours, ...note }, trx);
    }
    await recordAudit({
        ctx,
        action: "sales_invoice.renew",
        entityKind: "sales_invoice",
        entityId: invoice.id,
        payload: auditPayload(invoice, { validity_hours: payload.validity_hours, sms: note.sms }),
        trx,
    });
    return { invoice, link, sms };
}

/**
 * `POST /admin/sales-invoices/{id}/rotate-link` (§2.5): a new token for a link that went to the wrong
 * person; the old link answers 404 from now on. Nothing is texted, and the number the old link went to
 * is forgotten: a renew or the reminder goes to the buyer's mobile unless a new send names another.
 */
export async function rotateSalesInvoiceLink(ctx: HttpContext, id: number): Promise<SalesInvoiceSendOutcome> {
    const trx = currentTrx();
    const writer = writerOf(ctx);
    const invoice = await findSalesInvoice(id, { forUpdate: true });
    const effects = await permit(invoice, { type: "rotate_link" }, DateTime.utc());
    const minted = mintLinkToken();
    invoice.tokenHash = minted.hash;
    invoice.tokenCiphertext = minted.ciphertext;
    invoice.smsRecipient = null;
    invoice.updatedByUserId = writer.userId;
    invoice.useTransaction(trx);
    await invoice.save();
    for (const type of effects.events) await writeEvent(invoice, type, writer, {}, trx);
    await recordAudit({
        ctx,
        action: "sales_invoice.rotate_link",
        entityKind: "sales_invoice",
        entityId: invoice.id,
        payload: auditPayload(invoice),
        trx,
    });
    return { invoice, link: await linkView(invoice, minted.token), sms: { status: "skipped", reason: "not_requested" } };
}

/**
 * `POST /admin/sales-invoices/{id}/cancel` (§2.2): an open document is withdrawn; its link stays and
 * tells the customer «لغو شد». A draft is deleted instead (`E_SALES_INVOICE_NOT_OPEN`).
 */
export async function cancelSalesInvoice(ctx: HttpContext, id: number, reason: string | null): Promise<SalesInvoice> {
    const trx = currentTrx();
    const writer = writerOf(ctx);
    const invoice = await findSalesInvoice(id, { forUpdate: true });
    const now = DateTime.utc();
    const effects = await permit(invoice, { type: "cancel" }, now);
    invoice.status = effects.to;
    invoice.cancelledAt = now;
    invoice.cancelReason = reason;
    if (effects.clearPayLock) invoice.payLockUntil = null;
    invoice.updatedByUserId = writer.userId;
    invoice.useTransaction(trx);
    await invoice.save();
    for (const type of effects.events) await writeEvent(invoice, type, writer, { reason }, trx);
    await recordAudit({
        ctx,
        action: "sales_invoice.cancel",
        entityKind: "sales_invoice",
        entityId: invoice.id,
        payload: auditPayload(invoice, { reason }),
        trx,
    });
    return invoice;
}

/**
 * `GET /admin/sales-invoices/{id}/link`: the link and share texts again. 404 before the first send
 * (a draft has no link); 409 `E_SALES_INVOICE_LINK_UNAVAILABLE` when the stored link no longer
 * decrypts (make a new one).
 */
export async function salesInvoiceLink(id: number): Promise<SalesInvoiceLinkView> {
    const invoice = await findSalesInvoice(id);
    if (invoice.tokenCiphertext === null || invoice.status === "draft") throw salesInvoiceError("E_SALES_INVOICE_NOT_FOUND");
    const token = revealLinkToken(invoice.tokenCiphertext);
    if (token === null) throw salesInvoiceError("E_SALES_INVOICE_LINK_UNAVAILABLE");
    return linkView(invoice, token);
}
