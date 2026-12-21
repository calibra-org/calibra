import type { HttpContext } from "@adonisjs/core/http";

import { SupportRuleException } from "#exceptions/domain_exceptions";
import SupportTicketAttachment from "#models/support_ticket_attachment";
import { recordAudit } from "#services/admin_audit_log_service";
import { streamAttachment } from "#services/support/attachment_storage";
import { parseRef } from "#services/support/linked_refs";
import { readPrefs, updatePrefs } from "#services/support/notification_prefs";
import { assertNotImpersonated, canSeeTicket, viewerFromCtx } from "#services/support/ticket_access";
import { uploadPending } from "#services/support/ticket_attachments";
import {
    recordDeflection,
    subscribeIncident,
    supportMeta,
    supportSuggest,
    unsubscribeIncident,
} from "#services/support/ticket_meta";
import { attachmentLimit, ticketNotFound } from "#services/support/ticket_rules";
import { ticketSummaries } from "#services/support/ticket_views";
import { currentTenantId, currentTrx } from "#services/tenant_context";
import { toAdminAttachment } from "#transformers/support_ticket_transformer";
import { supportDeflectValidator, supportPrefsValidator, supportSuggestValidator } from "#validators/support/support_validator";

/**
 * The start flow around the tickets (`docs/support.md` §2, §5): meta (topics, impact targets, hours,
 * incidents, limits), live suggestions while the member types (inferred topic, help snippets,
 * incidents, duplicate tickets), «مشکلم حل شد» on a snippet, following an incident, and attachments
 * (pre-upload, streamed download). Gated by `support.use`.
 */
export default class AdminSupportController {
    /** `GET /api/v1/admin/support/meta`. */
    async meta(ctx: HttpContext) {
        return { data: await supportMeta(viewerFromCtx(ctx)) };
    }

    /** `GET /api/v1/admin/support/suggest?q=&category=&ref=&route=`. */
    async suggest(ctx: HttpContext) {
        const viewer = viewerFromCtx(ctx);
        const parsed = await supportSuggestValidator.validate(ctx.request.qs());
        const result = await supportSuggest(viewer, {
            q: parsed.q ?? "",
            category: parsed.category ?? null,
            ref: parseRef(parsed.ref),
            route: parsed.route ?? null,
        });
        return {
            data: {
                inferred_category: result.inferred.key,
                inferred_from: result.inferred.source,
                snippets: result.snippets,
                incidents: result.incidents,
                duplicates: await ticketSummaries(result.duplicates, viewer),
            },
        };
    }

    /** `POST /api/v1/admin/support/deflections` — the member's problem was solved by a snippet or an incident notice (201). */
    async deflect(ctx: HttpContext) {
        assertNotImpersonated(ctx);
        const payload = await ctx.request.validateUsing(supportDeflectValidator);
        const row = await recordDeflection(Number(ctx.auth.getUserOrFail().id), {
            snippetId: payload.snippet_id ?? null,
            incidentId: payload.incident_id ?? null,
            categoryKey: payload.category_key ?? null,
            query: payload.query ?? null,
        });
        ctx.response.status(201);
        return { data: { id: Number(row.id) } };
    }

    /** `POST /api/v1/admin/support/incidents/{id}/subscribe` — follow an incident's updates (no ticket). */
    async incidentSubscribe(ctx: HttpContext) {
        assertNotImpersonated(ctx);
        const userId = Number(ctx.auth.getUserOrFail().id);
        const incidentId = Number(ctx.params.id);
        const result = await subscribeIncident(userId, incidentId);
        if (!result) {
            throw new SupportRuleException(
                "E_SUPPORT_INCIDENT_NOT_FOUND",
                ctx.i18n.t("messages.support.errors.incident_not_found", {}, "This incident is over or does not exist."),
                404,
            );
        }
        if (result.created) {
            await recordAudit({
                ctx,
                action: "support.incident.subscribe",
                entityKind: "support_incident",
                entityId: incidentId,
                trx: currentTrx(),
            });
        }
        return { data: { incident_id: incidentId, subscribed: true } };
    }

    /** `DELETE /api/v1/admin/support/incidents/:id/subscribe` — stop following; idempotent. */
    async incidentUnsubscribe(ctx: HttpContext) {
        assertNotImpersonated(ctx);
        const userId = Number(ctx.auth.getUserOrFail().id);
        const incidentId = Number(ctx.params.id);
        const result = await unsubscribeIncident(userId, incidentId);
        if (result.removed) {
            await recordAudit({
                ctx,
                action: "support.incident.unsubscribe",
                entityKind: "support_incident",
                entityId: incidentId,
                trx: currentTrx(),
            });
        }
        return { data: { incident_id: incidentId, subscribed: false } };
    }

    /** `GET /api/v1/admin/support/preferences` — the caller's per-channel notification switches. */
    async preferences(ctx: HttpContext) {
        return { data: await readPrefs(viewerFromCtx(ctx).userId) };
    }

    /** `PATCH /api/v1/admin/support/preferences` — same value = `changed: false`, nothing written. */
    async updatePreferences(ctx: HttpContext) {
        assertNotImpersonated(ctx);
        const payload = await ctx.request.validateUsing(supportPrefsValidator);
        const result = await updatePrefs(viewerFromCtx(ctx).userId, payload);
        return { data: result.prefs, meta: { changed: result.changed } };
    }

    /** `POST /api/v1/admin/support/attachments` — one multipart `file`, held pending for a day (201). */
    async upload(ctx: HttpContext) {
        assertNotImpersonated(ctx);
        const file = ctx.request.file("file", { size: "20mb" });
        if (!file) throw attachmentLimit(ctx, "unknown");
        const row = await uploadPending(
            ctx,
            {
                size: file.size,
                tmpPath: file.tmpPath ?? null,
                clientName: file.clientName,
                headers: file.headers as Record<string, string>,
            },
            { kind: "member", id: Number(ctx.auth.getUserOrFail().id) },
        );
        ctx.response.status(201);
        return { data: toAdminAttachment(row) };
    }

    /**
     * `GET /api/v1/admin/support/attachments/{attId}` — streamed through the API with `nosniff` and a
     * sandbox CSP, never a bucket URL. A pending upload is its uploader's only; a sent one follows its
     * ticket's visibility and only exists here when its message is public (an operator's internal-note
     * file is never the shop's). Anything else is the same 404.
     */
    async download(ctx: HttpContext) {
        const viewer = viewerFromCtx(ctx);
        const row = await SupportTicketAttachment.query()
            .where("tenant_id", String(currentTenantId()))
            .where("id", Number(ctx.params.attId))
            .where((scope) => {
                scope.whereNull("message_id").orWhereExists((sub) => {
                    sub.from("support_ticket_messages as m")
                        .whereColumn("m.id", "support_ticket_attachments.message_id")
                        .whereColumn("m.tenant_id", "support_ticket_attachments.tenant_id")
                        .where("m.visibility", "public");
                });
            })
            .first();
        const allowed =
            row !== null &&
            (row.messageId === null
                ? row.uploadedByKind === "member" && Number(row.uploadedById) === viewer.userId
                : row.ticketId !== null && (await canSeeTicket(viewer, Number(row.ticketId))));
        if (!row || !allowed) throw ticketNotFound(ctx);
        await streamAttachment(ctx, row);
    }
}
