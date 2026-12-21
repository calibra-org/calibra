import type { DateTime } from "luxon";

import type SupportTicket from "#models/support_ticket";
import type SupportTicketAttachment from "#models/support_ticket_attachment";
import type SupportTicketEvent from "#models/support_ticket_event";
import type SupportTicketMessage from "#models/support_ticket_message";
import type { ResolvedRef } from "#services/support/linked_refs";
import type { ConsolePresence } from "#services/support/ticket_live";
import { isOurTurn, shopStatusOf } from "#services/support/ticket_rules";

/**
 * Raayti Support payloads for the console (`docs/support.md` §3): everything the shop never sees
 * (internal status, notes, internal events, tags, team, snooze, SLA stamps, operator ids) is here.
 * Plain functions, like the shop-side `support_ticket_transformer`.
 */

const iso = (value: DateTime | null | undefined): string | null => (value ? value.toUTC().toISO() : null);

/** Which target the SLA chip is counting down to. */
export type SlaTarget = "first_response" | "next_response" | "resolution";

/** `PlatformSupportSla`: the row's SLA chip (tone + text in the console). */
export interface PlatformSupportSla {
    state: "none" | "ok" | "due_soon" | "breached" | "paused";
    target: SlaTarget | null;
    due_at: string | null;
    /** Any target of this ticket was ever missed. */
    ever_breached: boolean;
}

/** The target a ticket is racing now (our turn only), and its due time. */
export function activeDue(ticket: SupportTicket): { target: SlaTarget; due: DateTime } | null {
    if (!isOurTurn(ticket.status) || ticket.spam) return null;
    const candidates: Array<{ target: SlaTarget; due: DateTime | null }> = [
        { target: "first_response", due: ticket.firstRespondedAt ? null : ticket.firstResponseDueAt },
        { target: "next_response", due: ticket.nextResponseDueAt },
        { target: "resolution", due: ticket.resolutionDueAt },
    ];
    let best: { target: SlaTarget; due: DateTime } | null = null;
    for (const candidate of candidates) {
        if (!candidate.due) continue;
        if (!best || candidate.due.toMillis() < best.due.toMillis()) best = { target: candidate.target, due: candidate.due };
    }
    return best;
}

export function slaOf(ticket: SupportTicket, now = Date.now()): PlatformSupportSla {
    const everBreached =
        ticket.slaFirstBreachedAt !== null || ticket.slaNextBreachedAt !== null || ticket.slaResolutionBreachedAt !== null;
    if (ticket.status === "awaiting_customer")
        return { state: "paused", target: null, due_at: null, ever_breached: everBreached };
    const active = activeDue(ticket);
    if (!active) return { state: "none", target: null, due_at: null, ever_breached: everBreached };
    const dueMs = active.due.toMillis();
    const state = dueMs <= now ? "breached" : ticket.slaWarnedAt ? "due_soon" : "ok";
    return { state, target: active.target, due_at: iso(active.due), ever_breached: everBreached };
}

export interface PlatformSupportShopRef {
    id: number;
    name: string;
    slug: string;
    plan_key: string | null;
}

export interface PlatformSupportMember {
    user_id: number;
    name: string | null;
    role: string | null;
    /** The member's profile photo (64px WebP), or `null`. */
    avatar_url: string | null;
}

export interface PlatformSupportOperatorRef {
    id: number;
    name: string;
    /** The operator's profile photo (64px WebP), or `null`. */
    avatar_url: string | null;
}

export interface PlatformSupportPresence {
    platform_user_id: number;
    name: string | null;
    state: "viewing" | "typing";
    at: string;
}

export function toPresence(entries: ConsolePresence[], names: Map<number, string>): PlatformSupportPresence[] {
    return entries.map((entry) => ({
        platform_user_id: entry.platform_user_id,
        name: names.get(entry.platform_user_id) ?? entry.first_name,
        state: entry.state,
        at: entry.at,
    }));
}

/** `PlatformSupportTicketRow`: one inbox row. */
export interface PlatformSupportTicketRow {
    id: number;
    number: number;
    subject: string;
    status: string;
    shop_status: string;
    priority: string;
    impact: string | null;
    category_key: string;
    team_key: string | null;
    channel: string;
    tags: string[];
    spam: boolean;
    snoozed_until: string | null;
    escalated: boolean;
    version: number;
    shop: PlatformSupportShopRef;
    requester: PlatformSupportMember | null;
    assignee: PlatformSupportOperatorRef | null;
    sla: PlatformSupportSla;
    presence: PlatformSupportPresence[];
    last_message_at: string | null;
    last_customer_message_at: string | null;
    created_at: string | null;
}

export interface RowExtras {
    shop: PlatformSupportShopRef;
    requester: PlatformSupportMember | null;
    assignee: PlatformSupportOperatorRef | null;
    presence: PlatformSupportPresence[];
}

export function toPlatformTicketRow(ticket: SupportTicket, extras: RowExtras): PlatformSupportTicketRow {
    const snoozed = ticket.snoozedUntil && ticket.snoozedUntil.toMillis() > Date.now() ? iso(ticket.snoozedUntil) : null;
    return {
        id: Number(ticket.id),
        number: Number(ticket.number),
        subject: ticket.subject,
        status: ticket.status,
        shop_status: shopStatusOf(ticket.status),
        priority: ticket.priority,
        impact: ticket.impact,
        category_key: ticket.categoryKey,
        team_key: ticket.teamKey,
        channel: ticket.channel,
        tags: ticket.tags ?? [],
        spam: ticket.spam,
        snoozed_until: snoozed,
        escalated: ticket.escalatedAt !== null,
        version: ticket.version,
        shop: extras.shop,
        requester: extras.requester,
        assignee: extras.assignee,
        sla: slaOf(ticket),
        presence: extras.presence,
        last_message_at: iso(ticket.lastMessageAt),
        last_customer_message_at: iso(ticket.lastCustomerMessageAt),
        created_at: iso(ticket.createdAt),
    };
}

export interface PlatformSupportAttachment {
    id: number;
    filename: string;
    mime: string;
    size: number;
    width: number | null;
    height: number | null;
    created_at: string | null;
    download_path: string;
}

export function toPlatformAttachment(row: SupportTicketAttachment): PlatformSupportAttachment {
    return {
        id: Number(row.id),
        filename: row.filename,
        mime: row.mime,
        size: Number(row.size),
        width: row.width,
        height: row.height,
        created_at: iso(row.createdAt),
        download_path: `/api/v1/platform/support/attachments/${row.id}`,
    };
}

/** `PlatformSupportMessage`: a public reply or an internal note. */
export interface PlatformSupportMessage {
    id: number;
    ticket_id: number;
    /** Set when the message came from a ticket merged into this one. */
    merged_from_number: number | null;
    author_kind: string;
    visibility: string;
    member: PlatformSupportMember | null;
    agent: PlatformSupportOperatorRef | null;
    body: string;
    source: string;
    mentions: number[];
    via_macro_id: number | null;
    attachments: PlatformSupportAttachment[];
    created_at: string | null;
}

export function toPlatformMessage(
    message: SupportTicketMessage,
    extras: {
        member: PlatformSupportMember | null;
        agent: PlatformSupportOperatorRef | null;
        attachments: SupportTicketAttachment[];
        mergedFromNumber: number | null;
    },
): PlatformSupportMessage {
    return {
        id: Number(message.id),
        ticket_id: Number(message.ticketId),
        merged_from_number: extras.mergedFromNumber,
        author_kind: message.authorKind,
        visibility: message.visibility,
        member: message.authorKind === "member" ? extras.member : null,
        agent: message.authorKind === "operator" ? extras.agent : null,
        body: message.body,
        source: message.source,
        mentions: (message.mentions ?? []).map(Number),
        via_macro_id: message.viaMacroId === null ? null : Number(message.viaMacroId),
        attachments: extras.attachments.map(toPlatformAttachment),
        created_at: iso(message.createdAt),
    };
}

/** `PlatformSupportEvent`. */
export interface PlatformSupportEvent {
    id: number;
    kind: string;
    from: unknown;
    to: unknown;
    actor_kind: string;
    actor_name: string | null;
    payload: Record<string, unknown>;
    internal: boolean;
    created_at: string | null;
}

export function toPlatformEvent(event: SupportTicketEvent, actorName: string | null): PlatformSupportEvent {
    return {
        id: Number(event.id),
        kind: event.kind,
        from: event.fromValue ?? null,
        to: event.toValue ?? null,
        actor_kind: event.actorKind,
        actor_name: actorName,
        payload: (event.payload ?? {}) as Record<string, unknown>,
        internal: event.internal,
        created_at: iso(event.createdAt),
    };
}

export interface TicketLink {
    id: number;
    number: number;
}

/** `PlatformSupportTicket`: the three-column ticket page minus the shop sidebar (`…/context`). */
export interface PlatformSupportTicket extends PlatformSupportTicketRow {
    fields: Record<string, string>;
    context: Record<string, unknown>;
    refs: ResolvedRef[];
    shared_with_shop: boolean;
    access_granted_until: string | null;
    escalated_at: string | null;
    first_response_due_at: string | null;
    next_response_due_at: string | null;
    resolution_due_at: string | null;
    first_responded_at: string | null;
    sla_paused_minutes: number;
    sla_first_breached_at: string | null;
    sla_next_breached_at: string | null;
    sla_resolution_breached_at: string | null;
    solved_at: string | null;
    closed_at: string | null;
    reopened_count: number;
    csat: { score: number | null; comment: string | null; rated_at: string | null; operator_id: number | null };
    followup_of: TicketLink | null;
    merged_into: TicketLink | null;
    merged_from: TicketLink[];
    followups: TicketLink[];
    incident: { id: number; title: string; status: string } | null;
    feature_request: { id: number; title: string; status: string; votes_count: number } | null;
    participants: Array<PlatformSupportMember & { participant_role: string; last_read_message_id: number | null }>;
    messages: PlatformSupportMessage[];
    events: PlatformSupportEvent[];
    member_typing: { user_id: number; name: string | null } | null;
    latest_public_message_id: number;
}

export function toPlatformTicket(
    ticket: SupportTicket,
    extras: RowExtras & Omit<PlatformSupportTicket, keyof PlatformSupportTicketRow | ScalarKeys>,
): PlatformSupportTicket {
    const access =
        ticket.accessGrantedUntil && ticket.accessGrantedUntil.toMillis() > Date.now() ? iso(ticket.accessGrantedUntil) : null;
    return {
        ...toPlatformTicketRow(ticket, extras),
        fields: (ticket.fields ?? {}) as Record<string, string>,
        context: (ticket.context ?? {}) as Record<string, unknown>,
        refs: extras.refs,
        shared_with_shop: ticket.sharedWithShop,
        access_granted_until: access,
        escalated_at: iso(ticket.escalatedAt),
        first_response_due_at: iso(ticket.firstResponseDueAt),
        next_response_due_at: iso(ticket.nextResponseDueAt),
        resolution_due_at: iso(ticket.resolutionDueAt),
        first_responded_at: iso(ticket.firstRespondedAt),
        sla_paused_minutes: ticket.slaPausedMinutes,
        sla_first_breached_at: iso(ticket.slaFirstBreachedAt),
        sla_next_breached_at: iso(ticket.slaNextBreachedAt),
        sla_resolution_breached_at: iso(ticket.slaResolutionBreachedAt),
        solved_at: iso(ticket.solvedAt),
        closed_at: iso(ticket.closedAt),
        reopened_count: ticket.reopenedCount,
        csat: {
            score: ticket.csatScore,
            comment: ticket.csatComment,
            rated_at: iso(ticket.csatAt),
            operator_id: ticket.csatOperatorId === null ? null : Number(ticket.csatOperatorId),
        },
        followup_of: extras.followup_of,
        merged_into: extras.merged_into,
        merged_from: extras.merged_from,
        followups: extras.followups,
        incident: extras.incident,
        feature_request: extras.feature_request,
        participants: extras.participants,
        messages: extras.messages,
        events: extras.events,
        member_typing: extras.member_typing,
        latest_public_message_id: extras.latest_public_message_id,
    };
}

/** The detail keys `toPlatformTicket` fills from the row itself. */
type ScalarKeys =
    | "fields"
    | "context"
    | "shared_with_shop"
    | "access_granted_until"
    | "escalated_at"
    | "first_response_due_at"
    | "next_response_due_at"
    | "resolution_due_at"
    | "first_responded_at"
    | "sla_paused_minutes"
    | "sla_first_breached_at"
    | "sla_next_breached_at"
    | "sla_resolution_breached_at"
    | "solved_at"
    | "closed_at"
    | "reopened_count"
    | "csat";
