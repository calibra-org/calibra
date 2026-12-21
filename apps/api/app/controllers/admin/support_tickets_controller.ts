import type { HttpContext } from "@adonisjs/core/http";
import { escapeLike, searchAlternates, searchTokens } from "@raayti/links";

import type SupportTicket from "#models/support_ticket";
import { parseRef } from "#services/support/linked_refs";
import {
    assertNotImpersonated,
    findVisibleTicket,
    isImpersonated,
    type SupportViewer,
    viewerFromCtx,
    visibleTickets,
} from "#services/support/ticket_access";
import { markMemberTyping, nudgeTicket } from "#services/support/ticket_live";
import { parseTicketNumber } from "#services/support/ticket_rules";
import {
    cancelPending,
    createFollowup,
    createTicket,
    escalateAsMember,
    markRead,
    rateTicket,
    replyAsMember,
    solveAsMember,
    updateTicket,
} from "#services/support/ticket_service";
import { ticketDetail, ticketSummaries } from "#services/support/ticket_views";
import { currentTenantId, currentTrx } from "#services/tenant_context";
import { adminSupportTicketsView } from "#table_views/admin/support_tickets";
import {
    type SupportListTab,
    supportCreateValidator,
    supportCsatValidator,
    supportEscalateValidator,
    supportListValidator,
    supportReadValidator,
    supportReplyValidator,
    supportUpdateValidator,
} from "#validators/support/support_validator";

type TicketQuery = ReturnType<typeof visibleTickets>;

/** The internal statuses behind each list tab. */
function applyTab(query: TicketQuery, tab: SupportListTab | undefined): void {
    switch (tab ?? "all") {
        case "open":
            query.whereNotIn("support_tickets.status", ["solved", "closed"]);
            break;
        case "awaiting_you":
            query.where("support_tickets.status", "awaiting_customer");
            break;
        case "solved":
            query.whereIn("support_tickets.status", ["solved", "closed"]);
            break;
        case "all":
            break;
    }
}

/**
 * The folded search over the subject and every public message (`search_text`, already folded), or a
 * ticket number (`#1234`, `۱۲۳۴`). Every word must match.
 */
function applySearch(query: TicketQuery, q: string | undefined): void {
    if (!q) return;
    const number = parseTicketNumber(q);
    const tokens = searchTokens(q);
    query.where((scope) => {
        if (number !== null) scope.orWhere("support_tickets.number", number);
        if (tokens.length > 0) {
            scope.orWhere((words) => {
                for (const token of tokens) {
                    const spellings = searchAlternates(token);
                    words.where((one) => {
                        for (const spelling of spellings)
                            one.orWhere("support_tickets.search_text", "like", `%${escapeLike(spelling)}%`);
                    });
                }
            });
        }
    });
}

/** The `linked` facet: tickets that point at one record (`order:123`). */
function applyLinked(query: TicketQuery, linked: string | undefined): void {
    const ref = parseRef(linked);
    if (!ref) return;
    query.whereRaw("support_tickets.linked_refs @> ?::jsonb", [JSON.stringify([{ kind: ref.kind, id: ref.id }])]);
}

/**
 * The shop's support tickets «پشتیبانی» (`docs/support.md` §2, §5): list with tabs, search and
 * facets, counts, the thread, and every member action on a ticket. Gated by `support.use` (staff and
 * up); what a member sees follows `ticket_access` (owner / admin all, staff own + CC'd + shared).
 * Writes refuse a console impersonation token (`E_SUPPORT_IMPERSONATED`).
 */
export default class AdminSupportTicketsController {
    private async ticket(ctx: HttpContext, viewer: SupportViewer, opts: { forUpdate?: boolean } = {}): Promise<SupportTicket> {
        return findVisibleTicket(ctx, viewer, Number(ctx.params.id), opts);
    }

    private async detail(ticket: SupportTicket, viewer: SupportViewer) {
        await ticket.refresh();
        return ticketDetail(ticket, viewer);
    }

    /** `GET /api/v1/admin/support/tickets` — TableView list + `tab`, `q`, `linked`. */
    async index(ctx: HttpContext) {
        const viewer = viewerFromCtx(ctx);
        const parsed = await supportListValidator.validate(ctx.request.qs());
        const query = visibleTickets(viewer);
        applyTab(query, parsed.tab);
        applySearch(query, parsed.q);
        applyLinked(query, parsed.linked);
        const { data: rows, meta } = await adminSupportTicketsView.run<SupportTicket>(query, parsed);
        return { data: await ticketSummaries(rows, viewer), meta };
    }

    /**
     * `GET /api/v1/admin/support/tickets/counts` — one count per tab (with the list's filters and
     * search), plus `unread` (tickets with a reply the caller has not read). The nav chip reads
     * `awaiting_you`.
     */
    async counts(ctx: HttpContext) {
        const viewer = viewerFromCtx(ctx);
        const parsed = await supportListValidator.validate(ctx.request.qs());
        const query = visibleTickets(viewer);
        applySearch(query, parsed.q);
        applyLinked(query, parsed.linked);
        const builder = adminSupportTicketsView.applyFilters(query, parsed);
        const row = (await builder
            .select(
                currentTrx().raw("count(*) as all_count"),
                currentTrx().raw("count(*) filter (where support_tickets.status not in ('solved', 'closed')) as open_count"),
                currentTrx().raw("count(*) filter (where support_tickets.status = 'awaiting_customer') as awaiting_count"),
                currentTrx().raw("count(*) filter (where support_tickets.status in ('solved', 'closed')) as solved_count"),
            )
            .pojo()
            .first()) as { all_count: string; open_count: string; awaiting_count: string; solved_count: string } | null;
        const unreadIds = await visibleTickets(viewer)
            .whereNotIn("support_tickets.status", ["closed"])
            .whereExists((sub) => {
                sub.from("support_ticket_participants as p")
                    .whereColumn("p.ticket_id", "support_tickets.id")
                    .whereColumn("p.tenant_id", "support_tickets.tenant_id")
                    .where("p.user_id", viewer.userId)
                    .whereExists((msg) => {
                        msg.from("support_ticket_messages as m")
                            .whereColumn("m.ticket_id", "support_tickets.id")
                            .whereColumn("m.tenant_id", "support_tickets.tenant_id")
                            .where("m.visibility", "public")
                            .whereRaw("m.id > coalesce(p.last_read_message_id, 0)")
                            .where((who) =>
                                who.whereNot("m.author_kind", "member").orWhereNot("m.author_user_id", viewer.userId),
                            );
                    });
            })
            .count("* as total")
            .first();
        return {
            data: {
                open: Number(row?.open_count ?? 0),
                awaiting_you: Number(row?.awaiting_count ?? 0),
                solved: Number(row?.solved_count ?? 0),
                all: Number(row?.all_count ?? 0),
                unread: Number(unreadIds?.$extras.total ?? 0),
            },
        };
    }

    /** `POST /api/v1/admin/support/tickets` — opens a ticket (201 with the thread and the undo deadline). */
    async store(ctx: HttpContext) {
        assertNotImpersonated(ctx);
        const viewer = viewerFromCtx(ctx);
        const payload = await ctx.request.validateUsing(supportCreateValidator);
        const ticket = await createTicket(ctx, {
            body: payload.body,
            subject: payload.subject ?? null,
            categoryKey: payload.category_key ?? null,
            impact: payload.impact ?? null,
            fields: payload.fields ?? null,
            linkedRefs: payload.linked_refs ?? [],
            context: payload.context ?? {},
            attachmentIds: payload.attachment_ids ?? [],
            sharedWithShop: payload.shared_with_shop,
            ccUserIds: payload.cc_user_ids ?? [],
            accessGrant: payload.access_grant ?? false,
        });
        ctx.response.status(201);
        return { data: await this.detail(ticket, viewer) };
    }

    /** `GET /api/v1/admin/support/tickets/{id}` — the thread: public messages and events only. */
    async show(ctx: HttpContext) {
        const viewer = viewerFromCtx(ctx);
        const ticket = await this.ticket(ctx, viewer);
        return { data: await ticketDetail(ticket, viewer) };
    }

    /** `POST /api/v1/admin/support/tickets/{id}/messages` — a reply (reopens a solved ticket). */
    async reply(ctx: HttpContext) {
        assertNotImpersonated(ctx);
        const viewer = viewerFromCtx(ctx);
        const payload = await ctx.request.validateUsing(supportReplyValidator);
        const ticket = await this.ticket(ctx, viewer, { forUpdate: true });
        await replyAsMember(ctx, ticket, { body: payload.body, attachmentIds: payload.attachment_ids ?? [] });
        ctx.response.status(201);
        return { data: await this.detail(ticket, viewer) };
    }

    /** `POST /api/v1/admin/support/tickets/{id}/solve` — «مشکلم حل شد». */
    async solve(ctx: HttpContext) {
        assertNotImpersonated(ctx);
        const viewer = viewerFromCtx(ctx);
        const ticket = await this.ticket(ctx, viewer, { forUpdate: true });
        await solveAsMember(ctx, ticket);
        return { data: await this.detail(ticket, viewer) };
    }

    /** `POST /api/v1/admin/support/tickets/{id}/followup` — a linked follow-up of a closed ticket (201). */
    async followup(ctx: HttpContext) {
        assertNotImpersonated(ctx);
        const viewer = viewerFromCtx(ctx);
        const payload = await ctx.request.validateUsing(supportReplyValidator);
        const original = await this.ticket(ctx, viewer, { forUpdate: true });
        const ticket = await createFollowup(ctx, original, { body: payload.body, attachmentIds: payload.attachment_ids ?? [] });
        ctx.response.status(201);
        return { data: await this.detail(ticket, viewer) };
    }

    /** `POST /api/v1/admin/support/tickets/{id}/escalate` — «درخواست سرپرست» (once per ticket). */
    async escalate(ctx: HttpContext) {
        assertNotImpersonated(ctx);
        const viewer = viewerFromCtx(ctx);
        const payload = await ctx.request.validateUsing(supportEscalateValidator);
        const ticket = await this.ticket(ctx, viewer, { forUpdate: true });
        await escalateAsMember(ctx, ticket, payload.reason ?? null);
        return { data: await this.detail(ticket, viewer) };
    }

    /** `PUT /api/v1/admin/support/tickets/{id}/csat` — the rating (changeable for 10 days). */
    async csat(ctx: HttpContext) {
        assertNotImpersonated(ctx);
        const viewer = viewerFromCtx(ctx);
        const payload = await ctx.request.validateUsing(supportCsatValidator);
        const ticket = await this.ticket(ctx, viewer, { forUpdate: true });
        const result = await rateTicket(ctx, ticket, { face: payload.score, comment: payload.comment ?? null });
        return { data: await this.detail(ticket, viewer), meta: { changed: result.changed, offer_reopen: result.offerReopen } };
    }

    /** `PATCH /api/v1/admin/support/tickets/{id}` — sharing, CC, temporary access, own mute (same value = no-op). */
    async update(ctx: HttpContext) {
        assertNotImpersonated(ctx);
        const viewer = viewerFromCtx(ctx);
        const payload = await ctx.request.validateUsing(supportUpdateValidator);
        const ticket = await this.ticket(ctx, viewer, { forUpdate: true });
        const changed = await updateTicket(
            ctx,
            ticket,
            {
                sharedWithShop: payload.shared_with_shop,
                ccUserIds: payload.cc_user_ids,
                accessGrant: payload.access_grant,
                muted: payload.muted,
            },
            viewer.viewAll,
        );
        return { data: await this.detail(ticket, viewer), meta: { changed } };
    }

    /**
     * `POST /api/v1/admin/support/tickets/{id}/read` — moves the caller's read position (receipts, unread
     * dot). Under a console impersonation it answers the current position and writes nothing: an operator
     * never reads for the member (that would fake the receipt and swallow the unread SMS).
     */
    async read(ctx: HttpContext) {
        const viewer = viewerFromCtx(ctx);
        const payload = await ctx.request.validateUsing(supportReadValidator);
        const ticket = await this.ticket(ctx, viewer);
        const position = await markRead(ctx, ticket, payload.message_id ?? null, { readOnly: isImpersonated(ctx) });
        return { data: { last_read_message_id: position } };
    }

    /** `DELETE /api/v1/admin/support/tickets/{id}/pending` — «لغو ارسال» inside the undo window (204). */
    async cancel(ctx: HttpContext) {
        assertNotImpersonated(ctx);
        const viewer = viewerFromCtx(ctx);
        const ticket = await this.ticket(ctx, viewer, { forUpdate: true });
        await cancelPending(ctx, ticket);
        return ctx.response.noContent();
    }

    /** `POST /api/v1/admin/support/tickets/{id}/typing` — the member's typing heartbeat (204). */
    async typing(ctx: HttpContext) {
        assertNotImpersonated(ctx);
        const viewer = viewerFromCtx(ctx);
        const ticket = await this.ticket(ctx, viewer);
        const user = ctx.auth.getUserOrFail();
        await markMemberTyping(currentTenantId(), Number(ticket.id), { userId: viewer.userId, name: user.displayName ?? null });
        nudgeTicket(Number(ticket.id), "typing");
        return ctx.response.noContent();
    }
}
