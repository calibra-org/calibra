import logger from "@adonisjs/core/services/logger";
import db from "@adonisjs/lucid/services/db";
import * as Sentry from "@sentry/node";
import type { DateTime } from "luxon";

import SalesInvoice from "#models/sales_invoice";
import { messagingConfig } from "#services/messaging/messaging_service";
import { quietHoursRelease, readQuietHours } from "#services/messaging/quiet_hours";
import { customerPhone } from "#services/sales_invoices/customers";
import { writeEvent, type Writer } from "#services/sales_invoices/invoice_service";
import { readSalesInvoiceSettings } from "#services/sales_invoices/invoice_settings";
import { revealLinkToken, salesInvoiceLinkUrl, salesInvoiceOrigin } from "#services/sales_invoices/links";
import { markSalesInvoicePaid } from "#services/sales_invoices/mark_paid";
import { paymentStates } from "#services/sales_invoices/payment_state";
import { queueLinkSms, smsNote } from "#services/sales_invoices/sending";
import { currentTrx } from "#services/tenant_context";
import { forEachTenant } from "#services/tenant_runner";

/**
 * `sales-invoices-sweep` (`docs/invoices.md` §9.3), every five minutes: texts one reminder halfway
 * through each unpaid document's window, and settles any document whose order is paid but whose paid
 * listener failed. The work is found across shops on `postgres_admin` by id cursor, then each document
 * is handled in its own shop transaction, re-checked under its row lock, so one failure costs one
 * document and nobody is reminded of something paid, cancelled or renewed a moment ago.
 */

/** A reminder closer than this to the deadline is dropped, not sent late. */
const REMINDER_MIN_LEFT_HOURS = 6;
const PAGE_SIZE = 200;

const SYSTEM_WRITER: Writer = { userId: null, grant: undefined, actorKind: "system" };

export interface SalesInvoicesSweepResult {
    reminded: number;
    repaired: number;
    failed: number;
}

interface Candidate {
    id: number;
    tenant_id: number;
    order_id: number | null;
}

/** Halfway through the current window (a renewal starts a new one), with enough time left. */
const REMINDER_DUE_SQL = `
    si.status = 'open' AND si.reminder_enabled AND si.reminder_sent_at IS NULL
    AND si.window_started_at IS NOT NULL AND si.expires_at IS NOT NULL
    AND CAST(:now AS timestamptz) >= si.window_started_at + (si.expires_at - si.window_started_at) / 2
    AND si.expires_at >= CAST(:now AS timestamptz) + interval '${REMINDER_MIN_LEFT_HOURS} hours'`;

const PAID_SQL = `si.status = 'open' AND o.date_paid_at IS NOT NULL`;

/** Every due document's id, page by page, live shops only. */
async function* candidates(where: string, now: DateTime, tenantId?: number): AsyncGenerator<Candidate> {
    let cursor = 0;
    for (;;) {
        const result = await db.connection("postgres_admin").rawQuery<{ rows: Array<Record<keyof Candidate, string | null>> }>(
            // oxlint-disable-next-line raayti/orders-listed-scope -- a document's own order, to see whether it was paid
            `SELECT si.id, si.tenant_id, si.order_id
               FROM sales_invoices si
               JOIN tenants t ON t.id = si.tenant_id AND t.deleted_at IS NULL
               LEFT JOIN orders o ON o.id = si.order_id AND o.tenant_id = si.tenant_id
              WHERE si.id > :cursor AND ${where}
                ${tenantId === undefined ? "" : "AND si.tenant_id = :tenantId"}
              ORDER BY si.id
              LIMIT ${PAGE_SIZE}`,
            { cursor, now: now.toISO()!, ...(tenantId === undefined ? {} : { tenantId }) },
        );
        for (const row of result.rows) {
            cursor = Number(row.id);
            yield { id: cursor, tenant_id: Number(row.tenant_id), order_id: row.order_id === null ? null : Number(row.order_id) };
        }
        if (result.rows.length < PAGE_SIZE) return;
    }
}

/** Runs `work` for one document in its shop's own transaction; a failure is logged and skipped. */
async function handle(candidate: Candidate, work: () => Promise<boolean>): Promise<"done" | "skipped" | "failed"> {
    let changed = false;
    try {
        await forEachTenant(async () => {
            changed = await work();
        }, candidate.tenant_id);
        return changed ? "done" : "skipped";
    } catch (error) {
        logger.error(
            { err: error, invoice_id: candidate.id, tenant_id: candidate.tenant_id },
            "sales-invoices-sweep: one document failed",
        );
        Sentry.captureException(error, { extra: { invoice_id: candidate.id } });
        return "failed";
    }
}

/**
 * Texts one document's reminder, or leaves it for a later run (quiet hours, a payment in progress) or
 * for good (no number, no SMS route). `reminder_sent_at` and the event commit with the queued SMS.
 */
async function remind(id: number, now: DateTime): Promise<boolean> {
    if (quietHoursRelease(now, await readQuietHours()) !== null) return false;
    if (!(await readSalesInvoiceSettings()).reminderEnabled) return false;
    const trx = currentTrx();
    const due = await trx.rawQuery<{ rows: unknown[] }>(
        `SELECT si.id FROM sales_invoices si WHERE si.id = :id AND ${REMINDER_DUE_SQL} FOR UPDATE SKIP LOCKED`,
        { id, now: now.toISO()! },
    );
    if (due.rows.length === 0) return false;
    const invoice = await SalesInvoice.query().where("id", id).firstOrFail();
    const { paying, settled } = (await paymentStates([invoice])).get(id)!;
    if (paying || settled) return false;

    const to = invoice.smsRecipient ?? customerPhone(invoice.buyer?.phone ?? null);
    const token = revealLinkToken(invoice.tokenCiphertext);
    if (to === null || token === null) return false;
    const sms = await queueLinkSms(
        invoice,
        to,
        salesInvoiceLinkUrl(await salesInvoiceOrigin(), token),
        "sales_invoice_reminder",
        `sales_invoice:${id}:reminder:${invoice.windowStartedAt!.toMillis()}`,
    );
    const note = smsNote(sms, to);
    /** No SMS route yet: a later run may still send it. Any other outcome used up this window's one text. */
    if (note.sms === "unavailable") return false;
    await trx.from("sales_invoices").where("id", id).update({ reminder_sent_at: now.toJSDate() });
    if (note.sms === "queued") await writeEvent(invoice, "reminder_sent", SYSTEM_WRITER, note, trx);
    return note.sms === "queued";
}

/** One run. `tenantId` limits it to a shop (tests). */
export async function sweepSalesInvoices(options: { tenantId?: number } = {}): Promise<SalesInvoicesSweepResult> {
    const now = messagingConfig.clock();
    const result: SalesInvoicesSweepResult = { reminded: 0, repaired: 0, failed: 0 };
    for await (const candidate of candidates(PAID_SQL, now, options.tenantId)) {
        const outcome = await handle(candidate, () => markSalesInvoicePaid(candidate.order_id!));
        if (outcome === "done") result.repaired += 1;
        if (outcome === "failed") result.failed += 1;
    }
    for await (const candidate of candidates(REMINDER_DUE_SQL, now, options.tenantId)) {
        const outcome = await handle(candidate, () => remind(candidate.id, now));
        if (outcome === "done") result.reminded += 1;
        if (outcome === "failed") result.failed += 1;
    }
    return result;
}
