import type { DateTime } from "luxon";

import type SupportTicket from "#models/support_ticket";
import type SupportTicketAttachment from "#models/support_ticket_attachment";
import type SupportTicketEvent from "#models/support_ticket_event";
import type SupportTicketMessage from "#models/support_ticket_message";
import type { ResolvedRef } from "#services/support/linked_refs";
import {
    CSAT_SCORES,
    isOurTurn,
    shopStatusOf,
    type ShopStatus,
    SUPPORT_LIMITS,
    TICKET_STATUSES,
    type TicketStatus,
} from "#services/support/ticket_rules";

/**
 * Raayti Support payloads for the shop (`docs/support.md` §5, the `forAdmin` shape). Plain functions
 * like `post_comment_transformer`. What the shop never gets is simply not picked: internal notes and
 * internal events (the loaders never read them), tags, team, snooze, SLA breach stamps, the internal
 * status (the shop reads one of five plain labels), operator emails and ids beyond a display name.
 */

const iso = (value: DateTime | null | undefined): string | null => (value ? value.toUTC().toISO() : null);

/** A shop member as the thread names them. */
export interface SupportPerson {
    user_id: number;
    name: string | null;
    /** The member's profile photo (64px WebP), or `null` without one. */
    avatar_url: string | null;
}

/** A Raayti operator as the shop sees them: a name, never an email or id. */
export interface SupportAgent {
    name: string | null;
    first_name: string | null;
    /** The operator's profile photo (64px WebP), or `null` without one. */
    avatar_url: string | null;
}

export function agentOf(name: string | null | undefined, avatarUrl: string | null = null): SupportAgent | null {
    const full = name?.trim() || null;
    if (!full) return null;
    return { name: full, first_name: full.split(/\s+/)[0] ?? full, avatar_url: avatarUrl };
}

/** `AdminSupportAttachment`. */
export interface AdminSupportAttachment {
    id: number;
    filename: string;
    mime: string;
    size: number;
    width: number | null;
    height: number | null;
    created_at: string | null;
    download_path: string;
}

export function toAdminAttachment(row: SupportTicketAttachment): AdminSupportAttachment {
    return {
        id: Number(row.id),
        filename: row.filename,
        mime: row.mime,
        size: Number(row.size),
        width: row.width,
        height: row.height,
        created_at: iso(row.createdAt),
        download_path: `/api/v1/admin/support/attachments/${row.id}`,
    };
}

/** What the list and the detail share. */
export interface TicketRowExtras {
    requester: SupportPerson | null;
    assignee: SupportAgent | null;
    unread: boolean;
}

/** `AdminSupportTicketSummary`: one row of «پشتیبانی». */
export interface AdminSupportTicketSummary {
    id: number;
    number: number;
    subject: string;
    status: ShopStatus;
    our_turn: boolean;
    category_key: string;
    priority: string;
    impact: string | null;
    channel: string;
    shared_with_shop: boolean;
    unread: boolean;
    requester: SupportPerson | null;
    assignee: SupportAgent | null;
    linked_refs: Array<{ kind: string; id: number }>;
    escalated: boolean;
    last_message_at: string | null;
    awaiting_since: string | null;
    solved_at: string | null;
    created_at: string | null;
}

export function toAdminTicketSummary(ticket: SupportTicket, extras: TicketRowExtras): AdminSupportTicketSummary {
    return {
        id: Number(ticket.id),
        number: Number(ticket.number),
        subject: ticket.subject,
        status: shopStatusOf(ticket.status),
        our_turn: isOurTurn(ticket.status),
        category_key: ticket.categoryKey,
        priority: ticket.priority,
        impact: ticket.impact,
        channel: ticket.channel,
        shared_with_shop: ticket.sharedWithShop,
        unread: extras.unread,
        requester: extras.requester,
        assignee: extras.assignee,
        linked_refs: (ticket.linkedRefs ?? []).map((ref) => ({ kind: ref.kind, id: Number(ref.id) })),
        escalated: ticket.escalatedAt !== null,
        last_message_at: iso(ticket.lastMessageAt),
        awaiting_since: ticket.status === "awaiting_customer" ? iso(ticket.awaitingSince) : null,
        solved_at: iso(ticket.solvedAt),
        created_at: iso(ticket.createdAt),
    };
}

/** `AdminSupportMessage`: a public message of the thread. */
export interface AdminSupportMessage {
    id: number;
    author_kind: "member" | "operator" | "system";
    member: SupportPerson | null;
    agent: SupportAgent | null;
    mine: boolean;
    body: string;
    source: string;
    /** Written through an AI assistant (MCP): the dashboard marks it «ثبت‌شده توسط دستیار هوش مصنوعی». */
    via_ai: boolean;
    attachments: AdminSupportAttachment[];
    /** Shop members (other than the author) whose read position has reached this message. */
    seen_by: SupportPerson[];
    /** The number of the ticket this message came from when that ticket was merged into this one. */
    merged_from_number: number | null;
    created_at: string | null;
}

export function toAdminMessage(
    message: SupportTicketMessage,
    extras: {
        member: SupportPerson | null;
        agent: SupportAgent | null;
        viewerId: number;
        attachments: SupportTicketAttachment[];
        seenBy: SupportPerson[];
        /** The source ticket's number when this message came in by a merge. */
        mergedFromNumber?: number | null;
    },
): AdminSupportMessage {
    return {
        id: Number(message.id),
        author_kind: message.authorKind,
        member: message.authorKind === "member" ? extras.member : null,
        agent: message.authorKind === "operator" ? extras.agent : null,
        mine: message.authorKind === "member" && Number(message.authorUserId) === extras.viewerId,
        body: message.body,
        source: message.source,
        via_ai: message.source === "mcp",
        attachments: extras.attachments.map(toAdminAttachment),
        seen_by: extras.seenBy,
        merged_from_number: extras.mergedFromNumber ?? null,
        created_at: iso(message.createdAt),
    };
}

/** Payload keys an event may show the shop; anything else stays in the console. */
const EVENT_PAYLOAD_KEYS = [
    "channel",
    "category",
    "priority",
    "followup_of",
    "ticket_id",
    "number",
    "title",
    "added",
    "removed",
    "reason",
    "by",
    "count",
    "status",
] as const;

/** `AdminSupportEvent`: a public timeline event («اولویت به فوری تغییر کرد»). */
export interface AdminSupportEvent {
    id: number;
    kind: string;
    from: unknown;
    to: unknown;
    actor_kind: string;
    member: SupportPerson | null;
    agent: SupportAgent | null;
    payload: Record<string, unknown>;
    created_at: string | null;
}

function scalarOrList(value: unknown): unknown {
    if (value === null || value === undefined) return null;
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
    if (Array.isArray(value)) return value.filter((item) => typeof item === "string" || typeof item === "number");
    return null;
}

/** An internal status as the shop's label; anything else unchanged. */
function shopStatusValue(value: unknown): unknown {
    return typeof value === "string" && (TICKET_STATUSES as readonly string[]).includes(value)
        ? shopStatusOf(value as TicketStatus)
        : value;
}

/**
 * Whether the shop sees an event: a status change shows only when the shop's label moves (new → open
 * is «در صف پشتیبانی» on both sides, so it is noise to the shop).
 */
export function shopSeesEvent(event: SupportTicketEvent): boolean {
    if (event.kind !== "status") return true;
    const from = shopStatusValue(scalarOrList(event.fromValue));
    const to = shopStatusValue(scalarOrList(event.toValue));
    return from === null || from !== to;
}

export function toAdminEvent(
    event: SupportTicketEvent,
    extras: { member: SupportPerson | null; agent: SupportAgent | null },
): AdminSupportEvent {
    const raw = (event.payload ?? {}) as Record<string, unknown>;
    const payload: Record<string, unknown> = {};
    for (const key of EVENT_PAYLOAD_KEYS) if (key in raw) payload[key] = scalarOrList(raw[key]);
    return {
        id: Number(event.id),
        kind: event.kind,
        from: event.kind === "status" ? shopStatusValue(scalarOrList(event.fromValue)) : scalarOrList(event.fromValue),
        to: event.kind === "status" ? shopStatusValue(scalarOrList(event.toValue)) : scalarOrList(event.toValue),
        actor_kind: event.actorKind,
        member: event.actorKind === "member" ? extras.member : null,
        agent: event.actorKind === "operator" ? extras.agent : null,
        payload,
        created_at: iso(event.createdAt),
    };
}

/** A participant of the ticket (requester or CC) with their read position. */
export interface AdminSupportParticipant extends SupportPerson {
    role: "requester" | "cc";
    /** The member's role in the shop (`null` once they left it). */
    member_role: "owner" | "admin" | "staff" | null;
    /** The member's account email, else phone: the quiet second line under their name. */
    contact: string | null;
    last_read_message_id: number | null;
}

/** What the caller may do on this ticket right now (the UI shows only these actions). */
export interface AdminSupportTicketCan {
    reply: boolean;
    solve: boolean;
    escalate: boolean;
    rate: boolean;
    followup: boolean;
    share: boolean;
    cc: boolean;
    grant_access: boolean;
    revoke_access: boolean;
    /** Until when «لغو ارسال» works, or `null`. */
    cancel_until: string | null;
}

/** `AdminSupportTicket`: the thread page. */
export interface AdminSupportTicket extends AdminSupportTicketSummary {
    fields: Record<string, string>;
    context: Record<string, unknown>;
    refs: ResolvedRef[];
    /** When the next answer from the team is due (the live promise), while it is the team's turn. */
    expected_reply_at: string | null;
    escalated_at: string | null;
    access_granted_until: string | null;
    closed_at: string | null;
    reopened_count: number;
    csat: {
        face: "great" | "okay" | "unhappy" | null;
        comment: string | null;
        rated_at: string | null;
        changeable_until: string | null;
    };
    followup_of: { id: number; number: number } | null;
    merged_into: { id: number; number: number } | null;
    followups: Array<{ id: number; number: number }>;
    incident: { id: number; title: string; status: string } | null;
    participants: AdminSupportParticipant[];
    messages: AdminSupportMessage[];
    events: AdminSupportEvent[];
    /** The operator typing on the ticket right now (their heartbeat), or `null`. */
    agent_typing: SupportAgent | null;
    my_last_read_message_id: number | null;
    /** The caller muted this ticket's notices; `null` when they are not a participant. */
    my_muted: boolean | null;
    can: AdminSupportTicketCan;
}

const FACES: Record<number, "great" | "okay" | "unhappy"> = {
    [CSAT_SCORES.great]: "great",
    [CSAT_SCORES.okay]: "okay",
    [CSAT_SCORES.unhappy]: "unhappy",
};

/** When the CSAT window closes (first rating, else the solve, plus the change window). */
export function csatChangeableUntil(ticket: SupportTicket): DateTime | null {
    const start = ticket.csatFirstAt ?? ticket.solvedAt;
    if (!start || ticket.mergedIntoId) return null;
    return start.plus({ days: SUPPORT_LIMITS.csatChangeDays });
}

/** The live promise: the pending next-response due, else the first-response due, while it is our turn. */
export function expectedReplyAt(ticket: SupportTicket): DateTime | null {
    if (!isOurTurn(ticket.status)) return null;
    return ticket.nextResponseDueAt ?? (ticket.firstRespondedAt ? null : ticket.firstResponseDueAt);
}

export function toAdminTicket(
    ticket: SupportTicket,
    extras: TicketRowExtras & {
        refs: ResolvedRef[];
        followupOf: { id: number; number: number } | null;
        mergedInto: { id: number; number: number } | null;
        followups: Array<{ id: number; number: number }>;
        incident: { id: number; title: string; status: string } | null;
        participants: AdminSupportParticipant[];
        messages: AdminSupportMessage[];
        events: AdminSupportEvent[];
        agentTyping: SupportAgent | null;
        myLastRead: number | null;
        myMuted: boolean | null;
        can: AdminSupportTicketCan;
    },
): AdminSupportTicket {
    const until = csatChangeableUntil(ticket);
    return {
        ...toAdminTicketSummary(ticket, extras),
        fields: (ticket.fields ?? {}) as Record<string, string>,
        context: (ticket.context ?? {}) as Record<string, unknown>,
        refs: extras.refs,
        expected_reply_at: iso(expectedReplyAt(ticket)),
        escalated_at: iso(ticket.escalatedAt),
        access_granted_until:
            ticket.accessGrantedUntil && ticket.accessGrantedUntil.toMillis() > Date.now()
                ? iso(ticket.accessGrantedUntil)
                : null,
        closed_at: iso(ticket.closedAt),
        reopened_count: ticket.reopenedCount,
        csat: {
            face: ticket.csatScore === null ? null : (FACES[ticket.csatScore] ?? null),
            comment: ticket.csatComment,
            rated_at: iso(ticket.csatAt),
            changeable_until: until && until.toMillis() > Date.now() ? iso(until) : null,
        },
        followup_of: extras.followupOf,
        merged_into: extras.mergedInto,
        followups: extras.followups,
        incident: extras.incident,
        participants: extras.participants,
        messages: extras.messages,
        events: extras.events,
        agent_typing: extras.agentTyping,
        my_last_read_message_id: extras.myLastRead,
        my_muted: extras.myMuted,
        can: extras.can,
    };
}
