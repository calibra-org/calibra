import type { HttpContext } from "@adonisjs/core/http";
import { DateTime } from "luxon";

import { PlatformError } from "#exceptions/platform_error";
import SupportTicketAttachment from "#models/support_ticket_attachment";
import { streamAttachment } from "#services/support/attachment_storage";
import { findView, listOperators } from "#services/support/console_settings";
import {
    applyPatch,
    bulkApply,
    type BulkAction,
    loadMacro,
    macroActions,
    markSeen,
    mergeTickets,
    operatorOf,
    renderMacroFor,
    replyAsOperator,
    setAway,
    takeNext,
} from "#services/support/console_ticket_service";
import {
    applyConsoleFilters,
    type ConsoleFilters,
    consoleRows,
    consoleTicketDetail,
    consoleTicketQuery,
    operatorBadge,
    operatorNames,
    orderBySla,
    viewCounts,
    viewSql,
} from "#services/support/console_tickets";
import { admin, pathId, tenantOfTicket, withShopContext, withTicket } from "#services/support/operator_context";
import { uploadPending } from "#services/support/ticket_attachments";
import { ticketContext } from "#services/support/ticket_context";
import { impersonateForTicket } from "#services/support/ticket_impersonation";
import { beatConsolePresence } from "#services/support/ticket_live";
import { attachmentLimit, type TicketPriority, type TicketStatus } from "#services/support/ticket_rules";
import { platformSupportTicketsView } from "#table_views/platform/support_tickets";
import { toPlatformAttachment, toPresence } from "#transformers/platform/support_ticket_transformer";
import {
    availabilityValidator,
    bulkValidator,
    consoleReplyValidator,
    consoleTicketsListValidator,
    createConsoleTicketAttachmentValidator,
    macroPreviewValidator,
    mergeValidator,
    patchTicketValidator,
    presenceValidator,
    seenValidator,
} from "#validators/platform/support_validator";

/** The ticket page, read in the ticket's shop context after any write committed. */
function detailOf(ctx: HttpContext, id: number) {
    return withTicket(ctx, id, (ticket) => consoleTicketDetail(ticket));
}

function snoozeOf(value: string | null | undefined): DateTime | null | undefined {
    if (value === undefined || value === null) return value;
    const at = DateTime.fromISO(value, { zone: "utc" });
    if (!at.isValid) throw new PlatformError(422, "E_SUPPORT_SNOOZE", "Snooze must be an ISO date-time");
    return at;
}

/**
 * Console → Support, the operator inbox and ticket page (`docs/support.md` §3): system and saved
 * views with live counts, filters and the SLA-first order, the ticket with its notes, timeline and
 * the shop sidebar, header edits with `version`, replies and notes, presence, merge, bulk actions,
 * «بعدی», «غایب» and the unread badge. Writes live in `console_ticket_service`; every route is behind
 * `platformAuth`.
 */
export default class PlatformSupportTicketsController {
    /** `GET /support/tickets` */
    async index(ctx: HttpContext) {
        const operator = operatorOf(ctx);
        const parsed = await consoleTicketsListValidator.validate(ctx.request.qs());
        const extras = parsed as typeof parsed & {
            view?: Parameters<typeof viewSql>[0];
            view_id?: number;
            q?: string;
            status?: string[];
            priority?: string[];
            category?: string[];
            team?: string[];
            assignee?: string;
            shop?: number;
            tier?: string;
            tag?: string;
            sla?: "breached" | "due_soon";
            spam?: boolean;
            emergency?: boolean;
        };
        let filters: ConsoleFilters = {};
        if (extras.view_id) {
            const saved = await findView(ctx, extras.view_id);
            if (!saved) throw new PlatformError(404, "E_SUPPORT_VIEW_NOT_FOUND", "Saved view not found");
            filters = saved.filters;
        }
        const assignee = extras.assignee;
        filters = {
            ...filters,
            ...(extras.q ? { q: extras.q } : {}),
            ...(extras.status?.length ? { status: extras.status as TicketStatus[] } : {}),
            ...(extras.priority?.length ? { priority: extras.priority as TicketPriority[] } : {}),
            ...(extras.category?.length ? { category: extras.category } : {}),
            ...(extras.team?.length ? { team: extras.team } : {}),
            ...(assignee ? { assignee: assignee === "me" || assignee === "none" ? assignee : Number(assignee) } : {}),
            ...(extras.shop ? { tenant_id: extras.shop } : {}),
            ...(extras.tier ? { tier: extras.tier } : {}),
            ...(extras.tag ? { tag: extras.tag } : {}),
            ...(extras.sla ? { sla: extras.sla } : {}),
            ...(extras.spam !== undefined ? { spam: extras.spam } : {}),
            ...(extras.emergency ? { emergency: true } : {}),
        };
        const query = consoleTicketQuery();
        applyConsoleFilters(query, filters, operator.id);
        if (extras.view) {
            const { sql, bindings } = viewSql(extras.view, operator.id);
            query.whereRaw(sql, bindings as never);
        }
        if (Object.keys(parsed.sort ?? {}).length === 0) orderBySla(query);
        const { data, meta } = await platformSupportTicketsView.run(query, parsed);
        return { data: await consoleRows(data as never), meta };
    }

    /** `GET /support/tickets/counts` — every system view's count and the caller's unread badge. */
    async counts(ctx: HttpContext) {
        const operator = operatorOf(ctx);
        return { data: { views: await viewCounts(operator.id), badge: await operatorBadge(operator.id) } };
    }

    /** `GET /support/tickets/:id` */
    async show(ctx: HttpContext) {
        return { data: await detailOf(ctx, pathId(ctx.params.id, "E_TICKET_NOT_FOUND")) };
    }

    /** `GET /support/tickets/:id/context` — the shop sidebar (heavier; loaded once, not polled). */
    async context(ctx: HttpContext) {
        const role = ctx.platformUser!.role;
        return {
            data: await withTicket(ctx, pathId(ctx.params.id, "E_TICKET_NOT_FOUND"), (ticket) => ticketContext(ticket, { role })),
        };
    }

    /** `PATCH /support/tickets/:id` — header fields; a same-value PATCH is 200 `changed: false`. */
    async update(ctx: HttpContext) {
        const operator = operatorOf(ctx);
        const id = pathId(ctx.params.id, "E_TICKET_NOT_FOUND");
        const body = await ctx.request.validateUsing(patchTicketValidator);
        const outcome = await withTicket(
            ctx,
            id,
            (ticket) =>
                applyPatch(
                    ctx,
                    ticket,
                    {
                        version: body.version,
                        status: body.status as TicketStatus | undefined,
                        priority: body.priority as TicketPriority | undefined,
                        categoryKey: body.category_key,
                        teamKey: body.team_key,
                        assigneeId: body.assignee_id,
                        tags: body.tags,
                        snoozedUntil: snoozeOf(body.snoozed_until),
                        spam: body.spam,
                        incidentId: body.incident_id,
                        featureRequestId: body.feature_request_id,
                    },
                    operator,
                ),
            { lock: true },
        );
        return { data: await detailOf(ctx, id), changed: outcome.changed };
    }

    /** `POST /support/tickets/:id/messages` — a public reply or an internal note (201). */
    async reply(ctx: HttpContext) {
        const id = pathId(ctx.params.id, "E_TICKET_NOT_FOUND");
        const body = await ctx.request.validateUsing(consoleReplyValidator);
        const message = await withTicket(
            ctx,
            id,
            (ticket) =>
                replyAsOperator(ctx, ticket, {
                    body: body.body,
                    visibility: body.visibility,
                    lastSeenMessageId: body.last_seen_message_id,
                    thenStatus: (body.then_status as TicketStatus | null | undefined) ?? null,
                    mentions: body.mentions,
                    attachmentIds: body.attachment_ids,
                    macroId: body.macro_id ?? null,
                }),
            { lock: true },
        );
        ctx.response.status(201);
        return { data: await detailOf(ctx, id), message_id: Number(message.id) };
    }

    /** `POST /support/tickets/:id/presence` — viewing / typing heartbeat; answers who else is here. */
    async presence(ctx: HttpContext) {
        const operator = operatorOf(ctx);
        const id = pathId(ctx.params.id, "E_TICKET_NOT_FOUND");
        const body = await ctx.request.validateUsing(presenceValidator);
        const tenantId = await tenantOfTicket(id);
        if (tenantId === null) throw new PlatformError(404, "E_TICKET_NOT_FOUND", "Ticket not found");
        const entries = await beatConsolePresence(tenantId, id, {
            platform_user_id: operator.id,
            first_name: operator.name.trim().split(/\s+/)[0] ?? null,
            state: body.state,
            visibility: body.visibility ?? "public",
        });
        const names = await operatorNames(
            admin(),
            entries.map((e) => e.platform_user_id),
        );
        return { data: toPresence(entries, names) };
    }

    /**
     * `POST /support/tickets/:id/impersonate` — signs in as the requester while their temporary-access
     * grant on this ticket is live (403 `E_SUPPORT_ACCESS_NOT_GRANTED` otherwise).
     */
    async impersonate(ctx: HttpContext) {
        const operator = operatorOf(ctx);
        return { data: await impersonateForTicket(ctx, operator, pathId(ctx.params.id, "E_TICKET_NOT_FOUND")) };
    }

    /** `POST /support/tickets/:id/merge` — merges this ticket into `target_id` (same shop). */
    async merge(ctx: HttpContext) {
        const id = pathId(ctx.params.id, "E_TICKET_NOT_FOUND");
        const body = await ctx.request.validateUsing(mergeValidator);
        const target = await mergeTickets(ctx, id, body.target_id);
        return { data: await detailOf(ctx, Number(target.id)) };
    }

    /** `POST /support/tickets/:id/macro-preview` — the macro's text rendered for this ticket. */
    async macroPreview(ctx: HttpContext) {
        const operator = operatorOf(ctx);
        const id = pathId(ctx.params.id, "E_TICKET_NOT_FOUND");
        const body = await ctx.request.validateUsing(macroPreviewValidator);
        const macro = await loadMacro(admin(), body.macro_id, operator.id);
        if (!macro) throw new PlatformError(404, "E_SUPPORT_MACRO_NOT_FOUND", "Macro not found");
        const rendered = await withTicket(ctx, id, (ticket) => renderMacroFor(ticket, operator, macro.body));
        return { data: { macro_id: macro.id, body: rendered, actions: macroActions(macro.actions) } };
    }

    /** `POST /support/tickets/bulk` — one action over up to 100 tickets, each in its own transaction. */
    async bulk(ctx: HttpContext) {
        const body = await ctx.request.validateUsing(bulkValidator);
        const action = bulkActionOf(body);
        return { data: await bulkApply(ctx, body.ids, action) };
    }

    /** `POST /support/take-next` — assigns the caller the most urgent unassigned ticket of their teams. */
    async takeNext(ctx: HttpContext) {
        const ticket = await takeNext(ctx);
        return { data: ticket ? await detailOf(ctx, Number(ticket.id)) : null };
    }

    /** `GET /support/operators` — live operators with teams and «غایب». */
    async operators() {
        return { data: await listOperators() };
    }

    /** `POST /support/availability` — «غایب» on / off; going away returns open tickets to the queue. */
    async availability(ctx: HttpContext) {
        const body = await ctx.request.validateUsing(availabilityValidator);
        return { data: await setAway(ctx, body.away) };
    }

    /** `POST /support/seen` — marks mentions read and / or the inbox seen (the badge). */
    async seen(ctx: HttpContext) {
        const operator = operatorOf(ctx);
        const body = await ctx.request.validateUsing(seenValidator);
        await markSeen(operator.id, { mentions: body.mentions ?? false, tickets: body.tickets ?? false });
        return { data: await operatorBadge(operator.id) };
    }

    /** `POST /support/attachments` — multipart `file` + `ticket_id`, held pending for a day (201). */
    async upload(ctx: HttpContext) {
        const operator = operatorOf(ctx);
        const { ticket_id: ticketId } = await createConsoleTicketAttachmentValidator.validate(ctx.request.only(["ticket_id"]));
        const file = ctx.request.file("file", { size: "20mb" });
        if (!file) throw attachmentLimit(ctx, "unknown");
        const tenantId = await tenantOfTicket(ticketId);
        if (tenantId === null) throw new PlatformError(404, "E_TICKET_NOT_FOUND", "Ticket not found");
        const row = await withShopContext(tenantId, () =>
            uploadPending(
                ctx,
                {
                    size: file.size,
                    tmpPath: file.tmpPath ?? null,
                    clientName: file.clientName,
                    headers: file.headers as Record<string, string>,
                },
                { kind: "operator", id: operator.id },
            ),
        );
        ctx.response.status(201);
        return { data: toPlatformAttachment(row) };
    }

    /**
     * `GET /support/attachments/:attId` — streamed through the API (`nosniff`, sandbox CSP). A pending
     * upload is its operator's only; a sent one, any operator's (internal notes included).
     */
    async download(ctx: HttpContext) {
        const operator = operatorOf(ctx);
        const id = pathId(ctx.params.attId, "E_SUPPORT_ATTACHMENT_NOT_FOUND");
        const row = await SupportTicketAttachment.query({ client: admin() }).where("id", id).first();
        const visible =
            row && (row.messageId !== null || (row.uploadedByKind === "operator" && Number(row.uploadedById) === operator.id));
        if (!row || !visible) throw new PlatformError(404, "E_SUPPORT_ATTACHMENT_NOT_FOUND", "Attachment not found");
        await streamAttachment(ctx, row);
    }
}

/** The validated bulk body as one action. */
function bulkActionOf(body: {
    action: BulkAction["kind"];
    assignee_id?: number | null;
    status?: string;
    priority?: string;
    team_key?: string;
    add_tags?: string[];
    remove_tags?: string[];
    incident_id?: number | null;
    macro_id?: number;
}): BulkAction {
    const missing = (field: string) => new PlatformError(422, "E_SUPPORT_BULK", "Missing value for this action", { field });
    switch (body.action) {
        case "assign":
            if (body.assignee_id === undefined) throw missing("assignee_id");
            return { kind: "assign", assigneeId: body.assignee_id };
        case "status":
            if (!body.status) throw missing("status");
            return { kind: "status", status: body.status as TicketStatus };
        case "priority":
            if (!body.priority) throw missing("priority");
            return { kind: "priority", priority: body.priority as TicketPriority };
        case "team":
            if (!body.team_key) throw missing("team_key");
            return { kind: "team", teamKey: body.team_key };
        case "tags":
            if (!body.add_tags?.length && !body.remove_tags?.length) throw missing("add_tags");
            return { kind: "tags", add: body.add_tags ?? [], remove: body.remove_tags ?? [] };
        case "incident":
            if (body.incident_id === undefined) throw missing("incident_id");
            return { kind: "incident", incidentId: body.incident_id };
        case "macro":
            if (!body.macro_id) throw missing("macro_id");
            return { kind: "macro", macroId: body.macro_id };
    }
}
