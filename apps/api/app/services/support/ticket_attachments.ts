import type { HttpContext } from "@adonisjs/core/http";
import logger from "@adonisjs/core/services/logger";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";
import { randomUUID } from "node:crypto";

import SupportTicketAttachment from "#models/support_ticket_attachment";
import {
    assertSupportStorage,
    attachmentKey,
    deleteAttachmentObject,
    moveToTicket,
    prepareAttachment,
    putAttachment,
    readUpload,
} from "#services/support/attachment_storage";
import { attachmentLimit, SUPPORT_LIMITS } from "#services/support/ticket_rules";
import { currentTenantId } from "#services/tenant_context";

/**
 * Ticket attachments on the shop side (`docs/support.md` §2 step 7, §5 "Attachments"): a file is
 * uploaded first (pending, under `…/tickets/pending/…`), then claimed by the message that sends it,
 * which moves the object under its ticket. A pending upload belongs to its uploader only and expires
 * after a day. The same file twice on one ticket is kept once (sha256), compared only among messages
 * of the same visibility, so an internal note never swallows a public file or reveals what it holds.
 */

/** Pending uploads one member may hold at once (a day's worth of drafts, not a file store). */
export const PENDING_UPLOADS_MAX = 20;

/** Who uploaded: a shop member (the console passes `operator`). */
export interface Uploader {
    kind: "member" | "operator";
    id: number;
}

/** Stores one multipart file as a pending upload of `uploader`. */
export async function uploadPending(
    ctx: HttpContext,
    file: { size: number; tmpPath?: string | null; clientName: string; headers?: Record<string, string> },
    uploader: Uploader,
): Promise<SupportTicketAttachment> {
    assertSupportStorage(ctx);
    const pending = await SupportTicketAttachment.query()
        .where("tenant_id", String(currentTenantId()))
        .whereNull("message_id")
        .where("uploaded_by_kind", uploader.kind)
        .where("uploaded_by_id", uploader.id)
        .where("created_at", ">", DateTime.utc().minus({ hours: SUPPORT_LIMITS.pendingUploadTtlHours }).toSQL()!)
        .count("* as total")
        .first();
    if (Number(pending?.$extras.total ?? 0) >= PENDING_UPLOADS_MAX) throw attachmentLimit(ctx, "count");
    const upload = await readUpload(file, ctx);
    const prepared = await prepareAttachment(
        { bytes: upload.bytes, filename: upload.filename, claimedMime: upload.claimedMime },
        ctx,
    );
    const key = attachmentKey(currentTenantId(), null, randomUUID());
    await putAttachment(key, prepared, ctx);
    try {
        return await SupportTicketAttachment.create({
            ticketId: null,
            messageId: null,
            diskKey: key,
            filename: prepared.filename,
            mime: prepared.mime,
            size: prepared.size,
            sha256: prepared.sha256,
            width: prepared.width,
            height: prepared.height,
            uploadedByKind: uploader.kind,
            uploadedById: uploader.id,
        });
    } catch (error) {
        await deleteAttachmentObject(key).catch(() => undefined);
        throw error;
    }
}

/**
 * Loads the pending uploads a message claims: every id must be `uploader`'s own, still pending and
 * younger than a day, and there may be at most {@link SUPPORT_LIMITS.attachmentsPerMessage}.
 * Throws `E_SUPPORT_ATTACHMENT_LIMIT` (`count` or `unknown`).
 */
export async function claimablePending(
    ctx: HttpContext | null,
    ids: readonly number[],
    uploader: Uploader,
): Promise<SupportTicketAttachment[]> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return [];
    if (unique.length > SUPPORT_LIMITS.attachmentsPerMessage) throw attachmentLimit(ctx, "count");
    const rows = await SupportTicketAttachment.query()
        .where("tenant_id", String(currentTenantId()))
        .whereIn("id", unique)
        .whereNull("message_id")
        .whereNull("ticket_id")
        .where("uploaded_by_kind", uploader.kind)
        .where("uploaded_by_id", uploader.id)
        .where("created_at", ">", DateTime.utc().minus({ hours: SUPPORT_LIMITS.pendingUploadTtlHours }).toSQL()!)
        .forUpdate();
    if (rows.length !== unique.length) throw attachmentLimit(ctx, "unknown");
    const order = new Map(unique.map((id, index) => [id, index]));
    return rows.sort((a, b) => order.get(Number(a.id))! - order.get(Number(b.id))!);
}

/**
 * Attaches claimed uploads to a message: moves each object under the ticket and stamps the row. A
 * file whose bytes the ticket already holds on a message of the same visibility is dropped (row and
 * object). If the request later rolls
 * back, the objects are moved back to their pending keys, so the uploads stay claimable.
 */
export async function attachToMessage(
    ctx: HttpContext | null,
    trx: TransactionClientContract,
    rows: SupportTicketAttachment[],
    ticketId: number,
    messageId: number,
): Promise<SupportTicketAttachment[]> {
    if (rows.length === 0) return [];
    const tenantId = currentTenantId();
    const existing = await SupportTicketAttachment.query({ client: trx })
        .where("tenant_id", String(tenantId))
        .where("ticket_id", ticketId)
        .whereExists((sub) => {
            sub.from("support_ticket_messages as m")
                .whereColumn("m.id", "support_ticket_attachments.message_id")
                .whereColumn("m.tenant_id", "support_ticket_attachments.tenant_id")
                .whereRaw("m.visibility = (select visibility from support_ticket_messages where id = ? and tenant_id = ?)", [
                    messageId,
                    String(tenantId),
                ]);
        })
        .select("sha256");
    const seen = new Set(existing.map((row) => row.sha256));
    const kept: SupportTicketAttachment[] = [];
    const moved: Array<{ from: string; to: string }> = [];
    const dropped: string[] = [];
    trx.after("rollback", async () => {
        for (const move of moved) {
            try {
                await moveToTicket(move.to, tenantId, "pending").catch(() => undefined);
            } catch (error) {
                logger.warn({ err: error, key: move.to }, "support attachment move-back failed");
            }
        }
    });
    trx.after("commit", async () => {
        for (const key of dropped) await deleteAttachmentObject(key).catch(() => undefined);
    });
    for (const row of rows) {
        if (seen.has(row.sha256)) {
            dropped.push(row.diskKey);
            await row.delete();
            continue;
        }
        seen.add(row.sha256);
        const from = row.diskKey;
        const to = await moveToTicket(from, tenantId, ticketId, ctx);
        moved.push({ from, to });
        row.diskKey = to;
        row.ticketId = ticketId;
        row.messageId = messageId;
        await row.save();
        kept.push(row);
    }
    return kept;
}

/** Deletes the objects of attachment rows that are going away with their ticket (after commit). */
export function deleteObjectsAfterCommit(trx: TransactionClientContract, keys: string[]): void {
    if (keys.length === 0) return;
    trx.after("commit", async () => {
        for (const key of keys) await deleteAttachmentObject(key).catch(() => undefined);
    });
}
