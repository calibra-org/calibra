import type SupportTicket from "#models/support_ticket";
import SupportTicketAttachment from "#models/support_ticket_attachment";
import SupportTicketEvent from "#models/support_ticket_event";
import SupportTicketMessage from "#models/support_ticket_message";
import SupportTicketParticipant from "#models/support_ticket_participant";
import { avatarUrls } from "#services/avatar_storage";
import { ActorDirectory } from "#services/members/actor_directory";
import { resolveRefs, storedRefs } from "#services/support/linked_refs";
import { type SupportViewer, visibleTickets } from "#services/support/ticket_access";
import { operatorPresence } from "#services/support/ticket_live";
import { isOpenStatus } from "#services/support/ticket_rules";
import { currentTenantId, currentTrx } from "#services/tenant_context";
import {
    type AdminSupportParticipant,
    type AdminSupportTicket,
    type AdminSupportTicketSummary,
    agentOf,
    csatChangeableUntil,
    type SupportAgent,
    type SupportPerson,
    shopSeesEvent,
    toAdminEvent,
    toAdminMessage,
    toAdminTicket,
    toAdminTicketSummary,
} from "#transformers/support_ticket_transformer";

/**
 * Builds the shop's ticket payloads (`docs/support.md` §2 "list" and "Thread"): names, unread state,
 * read receipts, resolved record chips, the public timeline. Every read rides the request
 * transaction with an explicit tenant filter; internal notes and internal events are never selected.
 */

const tenant = () => String(currentTenantId());

/** How a support thread shows one shop member. */
interface MemberInfo {
    name: string | null;
    avatarUrl: string | null;
    role: "owner" | "admin" | "staff" | null;
    contact: string | null;
}

/**
 * Members by user id: the display name (the account's email when there is none, as before), the
 * profile photo, the role in this shop and the account's email or phone. Removed members fall back to
 * {@link ActorDirectory}'s `deleted_admins` label.
 */
async function memberInfo(ids: Array<number | null | undefined>): Promise<Map<number, MemberInfo>> {
    const wanted = [...new Set(ids.filter((id): id is number => id !== null && id !== undefined))];
    const out = new Map<number, MemberInfo>();
    if (wanted.length === 0) return out;
    const trx = currentTrx();
    const rows = (await trx
        .from("users as u")
        .leftJoin("accounts as a", "a.id", "u.account_id")
        .where("u.tenant_id", tenant())
        .whereIn("u.id", wanted)
        .select(
            "u.id",
            "u.role",
            trx.raw("coalesce(u.avatar, a.avatar) as avatar"),
            trx.raw("coalesce(a.email, u.email) as email"),
            trx.raw("coalesce(a.phone, u.phone) as phone"),
        )) as Array<{
        id: number | string;
        role: string | null;
        avatar: unknown;
        email: string | null;
        phone: string | null;
    }>;
    const labels = await ActorDirectory.labels(currentTenantId(), wanted);
    for (const id of wanted) {
        const row = rows.find((item) => Number(item.id) === id);
        const label = labels.get(id);
        if (!row && !label) continue;
        const role = row?.role === "owner" || row?.role === "admin" || row?.role === "staff" ? row.role : null;
        out.set(id, {
            name: label ? (label.name ?? label.label) : null,
            avatarUrl: row ? (avatarUrls(row.avatar)?.small ?? null) : null,
            role,
            contact: row?.email ?? row?.phone ?? label?.email ?? null,
        });
    }
    return out;
}

/** Operators by platform user id: name and photo (never the email). */
async function agentNames(ids: Array<number | null | undefined>): Promise<Map<number, SupportAgent | null>> {
    const wanted = [...new Set(ids.filter((id): id is number => id !== null && id !== undefined))];
    const out = new Map<number, SupportAgent | null>();
    if (wanted.length === 0) return out;
    const rows = (await currentTrx().from("platform_users").whereIn("id", wanted).select("id", "name", "avatar")) as Array<{
        id: number | string;
        name: string;
        avatar: unknown;
    }>;
    for (const row of rows) out.set(Number(row.id), agentOf(row.name, avatarUrls(row.avatar)?.small ?? null));
    return out;
}

const person = (id: number | null | undefined, people: Map<number, MemberInfo>): SupportPerson | null => {
    if (id === null || id === undefined) return null;
    const info = people.get(Number(id));
    return { user_id: Number(id), name: info?.name ?? null, avatar_url: info?.avatarUrl ?? null };
};

/** For each ticket: is there a public message newer than the viewer's read position that they did not write? */
async function unreadOf(ticketIds: number[], viewerId: number): Promise<Set<number>> {
    const out = new Set<number>();
    if (ticketIds.length === 0) return out;
    const trx = currentTrx();
    const reads = (await trx
        .from("support_ticket_participants")
        .where("tenant_id", tenant())
        .whereIn("ticket_id", ticketIds)
        .where("user_id", viewerId)
        .select("ticket_id", "last_read_message_id")) as Array<{
        ticket_id: number | string;
        last_read_message_id: number | string | null;
    }>;
    if (reads.length === 0) return out;
    const position = new Map(reads.map((row) => [Number(row.ticket_id), Number(row.last_read_message_id ?? 0)]));
    const latest = (await trx
        .from("support_ticket_messages")
        .where("tenant_id", tenant())
        .whereIn("ticket_id", [...position.keys()])
        .where("visibility", "public")
        .where((scope) => scope.whereNot("author_kind", "member").orWhereNot("author_user_id", viewerId))
        .groupBy("ticket_id")
        .select("ticket_id")
        .max("id as latest")) as Array<{ ticket_id: number | string; latest: number | string }>;
    for (const row of latest) {
        const id = Number(row.ticket_id);
        if (Number(row.latest) > (position.get(id) ?? 0)) out.add(id);
    }
    return out;
}

/** List rows for tickets the viewer may see. */
export async function ticketSummaries(tickets: SupportTicket[], viewer: SupportViewer): Promise<AdminSupportTicketSummary[]> {
    const ids = tickets.map((ticket) => Number(ticket.id));
    const names = await memberInfo(
        tickets.map((ticket) => (ticket.requesterUserId === null ? null : Number(ticket.requesterUserId))),
    );
    const agents = await agentNames(
        tickets.map((ticket) => (ticket.assigneePlatformUserId === null ? null : Number(ticket.assigneePlatformUserId))),
    );
    const unread = await unreadOf(ids, viewer.userId);
    return tickets.map((ticket) =>
        toAdminTicketSummary(ticket, {
            requester: person(ticket.requesterUserId === null ? null : Number(ticket.requesterUserId), names),
            assignee: ticket.assigneePlatformUserId === null ? null : (agents.get(Number(ticket.assigneePlatformUserId)) ?? null),
            unread: unread.has(Number(ticket.id)),
        }),
    );
}

async function ticketNumbers(ids: Array<number | null>): Promise<Map<number, number>> {
    const wanted = [...new Set(ids.filter((id): id is number => id !== null))];
    const out = new Map<number, number>();
    if (wanted.length === 0) return out;
    const rows = (await currentTrx()
        .from("support_tickets")
        .where("tenant_id", tenant())
        .whereIn("id", wanted)
        .select("id", "number")) as Array<{
        id: number | string;
        number: number | string;
    }>;
    for (const row of rows) out.set(Number(row.id), Number(row.number));
    return out;
}

/**
 * The thread page for `viewer`. The public messages of tickets merged into this one are shown inline
 * (§3 "Merge"), each marked with its source number, but only sources the viewer may see themselves.
 */
export async function ticketDetail(ticket: SupportTicket, viewer: SupportViewer): Promise<AdminSupportTicket> {
    const ticketId = Number(ticket.id);
    const trx = currentTrx();
    const sources = await visibleTickets(viewer)
        .where("support_tickets.merged_into_id", ticketId)
        .select("support_tickets.id", "support_tickets.number");
    const sourceNumber = new Map(sources.map((row) => [Number(row.id), Number(row.number)]));
    const threadIds = [ticketId, ...sourceNumber.keys()];
    const messages = await SupportTicketMessage.query()
        .where("tenant_id", tenant())
        .whereIn("ticket_id", threadIds)
        .where("visibility", "public")
        .orderBy("created_at", "asc")
        .orderBy("id", "asc");
    const attachments = await SupportTicketAttachment.query()
        .where("tenant_id", tenant())
        .whereIn("ticket_id", threadIds)
        .whereNotNull("message_id")
        .orderBy("id", "asc");
    const events = await SupportTicketEvent.query()
        .where("tenant_id", tenant())
        .where("ticket_id", ticketId)
        .where("internal", false)
        .orderBy("id", "asc");
    const participants = await SupportTicketParticipant.query()
        .where("tenant_id", tenant())
        .where("ticket_id", ticketId)
        .orderBy("id", "asc");
    const memberIds = [
        ticket.requesterUserId === null ? null : Number(ticket.requesterUserId),
        ...messages.map((m) => (m.authorUserId === null ? null : Number(m.authorUserId))),
        ...events.filter((e) => e.actorKind === "member").map((e) => (e.actorId === null ? null : Number(e.actorId))),
        ...participants.map((p) => Number(p.userId)),
    ];
    const agentIds = [
        ticket.assigneePlatformUserId === null ? null : Number(ticket.assigneePlatformUserId),
        ...messages.map((m) => (m.authorPlatformUserId === null ? null : Number(m.authorPlatformUserId))),
        ...events.filter((e) => e.actorKind === "operator").map((e) => (e.actorId === null ? null : Number(e.actorId))),
    ];
    const names = await memberInfo(memberIds);
    const agents = await agentNames(agentIds);
    const unread = await unreadOf([ticketId], viewer.userId);
    const refs = await resolveRefs(trx, currentTenantId(), storedRefs(ticket.linkedRefs));
    const numbers = await ticketNumbers([
        ticket.followupOfId === null ? null : Number(ticket.followupOfId),
        ticket.mergedIntoId === null ? null : Number(ticket.mergedIntoId),
    ]);
    const followupRows = (await trx
        .from("support_tickets")
        .where("tenant_id", tenant())
        .where("followup_of_id", ticketId)
        .orderBy("id", "asc")
        .select("id", "number")) as Array<{ id: number | string; number: number | string }>;
    const incident =
        ticket.incidentId === null
            ? null
            : ((await trx
                  .from("support_incidents")
                  .where("id", Number(ticket.incidentId))
                  .select("id", "title", "status")
                  .first()) as {
                  id: number | string;
                  title: string;
                  status: string;
              } | null);
    const presence = await operatorPresence(currentTenantId(), ticketId);

    const byMessage = new Map<number, SupportTicketAttachment[]>();
    for (const attachment of attachments) {
        const key = Number(attachment.messageId);
        byMessage.set(key, [...(byMessage.get(key) ?? []), attachment]);
    }
    const reads = participants.map((p) => ({ userId: Number(p.userId), lastRead: Number(p.lastReadMessageId ?? 0) }));
    const participantViews: AdminSupportParticipant[] = participants.map((p) => ({
        ...person(Number(p.userId), names)!,
        role: p.role === "requester" ? "requester" : "cc",
        member_role: names.get(Number(p.userId))?.role ?? null,
        contact: names.get(Number(p.userId))?.contact ?? null,
        last_read_message_id: p.lastReadMessageId === null ? null : Number(p.lastReadMessageId),
    }));
    const mine = reads.find((r) => r.userId === viewer.userId) ?? null;
    const isRequester = ticket.requesterUserId !== null && Number(ticket.requesterUserId) === viewer.userId;
    const open = isOpenStatus(ticket.status);
    const accessActive = ticket.accessGrantedUntil !== null && ticket.accessGrantedUntil.toMillis() > Date.now();
    const csatUntil = csatChangeableUntil(ticket);
    const cancelUntil =
        isRequester &&
        ticket.notifyOperatorsAt &&
        ticket.notifyOperatorsAt.toMillis() > Date.now() &&
        messages.filter((m) => Number(m.ticketId) === ticketId).length <= 1
            ? ticket.notifyOperatorsAt.toUTC().toISO()
            : null;

    return toAdminTicket(ticket, {
        requester: person(ticket.requesterUserId === null ? null : Number(ticket.requesterUserId), names),
        assignee: ticket.assigneePlatformUserId === null ? null : (agents.get(Number(ticket.assigneePlatformUserId)) ?? null),
        unread: unread.has(ticketId),
        refs,
        followupOf:
            ticket.followupOfId === null
                ? null
                : { id: Number(ticket.followupOfId), number: numbers.get(Number(ticket.followupOfId)) ?? 0 },
        mergedInto:
            ticket.mergedIntoId === null
                ? null
                : { id: Number(ticket.mergedIntoId), number: numbers.get(Number(ticket.mergedIntoId)) ?? 0 },
        followups: followupRows.map((row) => ({ id: Number(row.id), number: Number(row.number) })),
        incident: incident ? { id: Number(incident.id), title: incident.title, status: incident.status } : null,
        participants: participantViews,
        messages: messages.map((message) => {
            const id = Number(message.id);
            const author = message.authorUserId === null ? null : Number(message.authorUserId);
            return toAdminMessage(message, {
                member: person(author, names),
                agent: message.authorPlatformUserId === null ? null : (agents.get(Number(message.authorPlatformUserId)) ?? null),
                viewerId: viewer.userId,
                attachments: byMessage.get(id) ?? [],
                mergedFromNumber: sourceNumber.get(Number(message.ticketId)) ?? null,
                seenBy: reads.filter((r) => r.lastRead >= id && r.userId !== author).map((r) => person(r.userId, names)!),
            });
        }),
        events: events.filter(shopSeesEvent).map((event) =>
            toAdminEvent(event, {
                member:
                    event.actorKind === "member" ? person(event.actorId === null ? null : Number(event.actorId), names) : null,
                agent:
                    event.actorKind === "operator" && event.actorId !== null ? (agents.get(Number(event.actorId)) ?? null) : null,
            }),
        ),
        agentTyping: presence?.state === "typing" ? agentOf(presence.first_name) : null,
        myLastRead: mine ? mine.lastRead || null : null,
        myMuted: participants.find((p) => Number(p.userId) === viewer.userId)?.notifyMuted ?? null,
        can: {
            reply: ticket.status !== "closed",
            solve: open,
            escalate: open && ticket.escalatedAt === null,
            rate: csatUntil !== null && csatUntil.toMillis() > Date.now() && ticket.solvedAt !== null,
            followup: ticket.status === "closed" && ticket.mergedIntoId === null,
            share: isRequester || viewer.viewAll,
            cc: isRequester || viewer.viewAll,
            grant_access: isRequester && open && !accessActive,
            revoke_access: accessActive && (isRequester || viewer.viewAll),
            cancel_until: cancelUntil,
        },
    });
}
