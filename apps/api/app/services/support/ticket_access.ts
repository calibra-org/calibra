import type { HttpContext } from "@adonisjs/core/http";
import type { ModelQueryBuilderContract } from "@adonisjs/lucid/types/model";

import { can } from "#authz/capabilities";
import SupportTicket from "#models/support_ticket";
import type User from "#models/user";
import { impersonationOf } from "#services/auth/impersonation";
import { supportImpersonated, ticketNotFound } from "#services/support/ticket_rules";
import { currentTenantId } from "#services/tenant_context";

/**
 * Who may see which ticket on the shop side (`docs/support.md` §2 "Visibility and sharing", owner
 * decision §7.1): owners and admins (`support.view_all`) see every ticket of the shop; staff see
 * the ones they opened, the ones they are CC'd on and the ones shared with the shop. A ticket a
 * member may not see answers the same 404 as one that does not exist.
 */

export interface SupportViewer {
    userId: number;
    viewAll: boolean;
}

export function viewerOf(user: Pick<User, "id" | "role">): SupportViewer {
    return { userId: Number(user.id), viewAll: can(user.role, "support.view_all") };
}

export function viewerFromCtx(ctx: HttpContext): SupportViewer {
    return viewerOf(ctx.auth.getUserOrFail());
}

type TicketQuery = ModelQueryBuilderContract<typeof SupportTicket, SupportTicket>;

/** Narrows a ticket query to what `viewer` may see (the tenant filter is the caller's). */
export function scopeVisible(query: TicketQuery, viewer: SupportViewer): TicketQuery {
    if (viewer.viewAll) return query;
    return query.where((scope) => {
        scope
            .where("support_tickets.requester_user_id", viewer.userId)
            .orWhere("support_tickets.shared_with_shop", true)
            .orWhereExists((sub) => {
                sub.from("support_ticket_participants as stp")
                    .whereColumn("stp.ticket_id", "support_tickets.id")
                    .whereColumn("stp.tenant_id", "support_tickets.tenant_id")
                    .where("stp.user_id", viewer.userId);
            });
    });
}

/** The shop's tickets `viewer` may see. */
export function visibleTickets(viewer: SupportViewer): TicketQuery {
    return scopeVisible(SupportTicket.query().where("support_tickets.tenant_id", String(currentTenantId())), viewer);
}

/** One ticket `viewer` may see, optionally locked for the write that follows; else 404. */
export async function findVisibleTicket(
    ctx: HttpContext | null,
    viewer: SupportViewer,
    id: number,
    opts: { forUpdate?: boolean } = {},
): Promise<SupportTicket> {
    const query = visibleTickets(viewer).where("support_tickets.id", id);
    if (opts.forUpdate) query.forUpdate();
    const ticket = await query.first();
    if (!ticket) throw ticketNotFound(ctx);
    return ticket;
}

/** Whether `viewer` may see `ticket` (for a row already loaded, such as a Transmit subscribe). */
export async function canSeeTicket(viewer: SupportViewer, ticketId: number): Promise<boolean> {
    return (await visibleTickets(viewer).where("support_tickets.id", ticketId).select("support_tickets.id").first()) !== null;
}

/**
 * Support writes refuse a console impersonation token (403 `E_SUPPORT_IMPERSONATED`, §5): an operator
 * signed in as a member must never speak as the member. Reads stay open, so the operator can see
 * what the member sees.
 */
export function assertNotImpersonated(ctx: HttpContext): void {
    if (isImpersonated(ctx)) throw supportImpersonated(ctx);
}

/** Whether the request carries a console impersonation token. */
export function isImpersonated(ctx: HttpContext): boolean {
    return impersonationOf(ctx.auth.getUserOrFail().currentAccessToken) !== null;
}
