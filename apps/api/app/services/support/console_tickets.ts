import type { QueryClientContract } from "@adonisjs/lucid/types/database";
import type { ModelQueryBuilderContract } from "@adonisjs/lucid/types/model";
import { escapeLike, searchAlternates, searchTokens } from "@raayti/links";

import SupportTicket from "#models/support_ticket";
import SupportTicketAttachment from "#models/support_ticket_attachment";
import SupportTicketEvent from "#models/support_ticket_event";
import SupportTicketMessage from "#models/support_ticket_message";
import SupportTicketParticipant from "#models/support_ticket_participant";
import { avatarUrls } from "#services/avatar_storage";
import { ActorDirectory } from "#services/members/actor_directory";
import { resolveRefs, storedRefs } from "#services/support/linked_refs";
import { admin } from "#services/support/operator_context";
import { consolePresence, memberTyping } from "#services/support/ticket_live";
import { parseTicketNumber, type TicketPriority, type TicketStatus } from "#services/support/ticket_rules";
import { currentTenantId, currentTrx } from "#services/tenant_context";
import {
    type PlatformSupportMember,
    type PlatformSupportOperatorRef,
    type PlatformSupportShopRef,
    type PlatformSupportTicket,
    type PlatformSupportTicketRow,
    toPlatformEvent,
    toPlatformMessage,
    toPlatformTicket,
    toPlatformTicketRow,
    toPresence,
} from "#transformers/platform/support_ticket_transformer";

/**
 * The console inbox and ticket reads (`docs/support.md` §3 "Inbox", "Ticket"): system views as SQL
 * predicates (shared by the list and the per-view counts), saved-view filters, the SLA-first default
 * order, and the console payloads. Lists read across shops on `postgres_admin`; a ticket's detail is
 * built inside its shop context (`operator_context#withTicket`).
 */

/** The inbox's system views, each with a live count. */
export const SYSTEM_VIEWS = [
    "mine",
    "unassigned",
    "open",
    "sla",
    "urgent",
    "waiting",
    "on_hold",
    "snoozed",
    "mentions",
    "solved",
    "all",
] as const;
export type SystemView = (typeof SYSTEM_VIEWS)[number];

/** Filters a list, a saved view or a bulk selection may carry. */
export interface ConsoleFilters {
    status?: TicketStatus[];
    priority?: TicketPriority[];
    category?: string[];
    team?: string[];
    /** An operator id, `none` (unassigned) or `me`. */
    assignee?: number | "none" | "me";
    tenant_id?: number;
    /** The shop's plan key. */
    tier?: string;
    tag?: string;
    sla?: "breached" | "due_soon";
    channel?: string;
    q?: string;
    /** `true` lists only spam; otherwise spam is left out. */
    spam?: boolean;
    /** `true` lists only tickets the shop flagged «the shop is down» (impact `shop_down`). */
    emergency?: boolean;
}

/** Keys a saved view may store (anything else in its JSON is ignored). */
export const SAVED_FILTER_KEYS = [
    "status",
    "priority",
    "category",
    "team",
    "assignee",
    "tenant_id",
    "tier",
    "tag",
    "sla",
    "channel",
    "q",
    "spam",
    "emergency",
] as const;

/** The target a ticket is racing now, as SQL (null when it is not our turn). */
export const ACTIVE_DUE_SQL = `(CASE WHEN support_tickets.status IN ('new', 'open', 'on_hold') AND NOT support_tickets.spam
    THEN LEAST(CASE WHEN support_tickets.first_responded_at IS NULL THEN support_tickets.first_response_due_at END,
               support_tickets.next_response_due_at, support_tickets.resolution_due_at) END)`;

const OPEN = "support_tickets.status NOT IN ('solved', 'closed')";
const NOT_SNOOZED = "(support_tickets.snoozed_until IS NULL OR support_tickets.snoozed_until <= now())";
const MENTIONS = `EXISTS (SELECT 1 FROM support_ticket_messages m WHERE m.tenant_id = support_tickets.tenant_id
    AND m.ticket_id = support_tickets.id AND m.visibility = 'internal' AND m.mentions @> ARRAY[?]::bigint[])`;

/** The predicate of a system view for operator `me` (spam handled by the caller). */
export function viewSql(view: SystemView, me: number): { sql: string; bindings: unknown[] } {
    switch (view) {
        case "mine":
            return { sql: `${OPEN} AND ${NOT_SNOOZED} AND support_tickets.assignee_platform_user_id = ?`, bindings: [me] };
        case "unassigned":
            return { sql: `${OPEN} AND ${NOT_SNOOZED} AND support_tickets.assignee_platform_user_id IS NULL`, bindings: [] };
        case "open":
            return { sql: `${OPEN} AND ${NOT_SNOOZED}`, bindings: [] };
        case "sla":
            return {
                sql: `${OPEN} AND (${ACTIVE_DUE_SQL} <= now() OR (${ACTIVE_DUE_SQL} IS NOT NULL AND support_tickets.sla_warned_at IS NOT NULL))`,
                bindings: [],
            };
        case "urgent":
            return { sql: `${OPEN} AND support_tickets.priority = 'urgent'`, bindings: [] };
        case "waiting":
            return { sql: "support_tickets.status = 'awaiting_customer'", bindings: [] };
        case "on_hold":
            return { sql: `support_tickets.status = 'on_hold' AND ${NOT_SNOOZED}`, bindings: [] };
        case "snoozed":
            return { sql: `${OPEN} AND support_tickets.snoozed_until > now()`, bindings: [] };
        case "mentions":
            return { sql: MENTIONS, bindings: [me] };
        case "solved":
            return {
                sql: "support_tickets.status IN ('solved', 'closed') AND support_tickets.solved_at >= now() - interval '7 days'",
                bindings: [],
            };
        case "all":
            return { sql: "TRUE", bindings: [] };
    }
}

type TicketQuery = ModelQueryBuilderContract<typeof SupportTicket, SupportTicket>;

/** Every ticket of every shop, on the admin connection. */
export function consoleTicketQuery(): TicketQuery {
    return SupportTicket.query({ client: admin() });
}

/** The folded search, or a `#1234` number. Every word must match. */
export function applyConsoleSearch(query: TicketQuery, q: string | undefined): void {
    const text = q?.trim();
    if (!text) return;
    const number = parseTicketNumber(text);
    const tokens = searchTokens(text);
    query.where((scope) => {
        if (number !== null) scope.orWhere("support_tickets.number", number);
        if (tokens.length > 0) {
            scope.orWhere((words) => {
                for (const token of tokens) {
                    words.where((one) => {
                        for (const spelling of searchAlternates(token))
                            one.orWhere("support_tickets.search_text", "like", `%${escapeLike(spelling)}%`);
                    });
                }
            });
        }
    });
}

/** Applies list / saved-view filters. */
export function applyConsoleFilters(query: TicketQuery, filters: ConsoleFilters, me: number): void {
    if (filters.spam === true) query.where("support_tickets.spam", true);
    else query.where("support_tickets.spam", false);
    if (filters.status?.length) query.whereIn("support_tickets.status", filters.status);
    if (filters.priority?.length) query.whereIn("support_tickets.priority", filters.priority);
    if (filters.category?.length) query.whereIn("support_tickets.category_key", filters.category);
    if (filters.team?.length) query.whereIn("support_tickets.team_key", filters.team);
    if (filters.assignee === "none") query.whereNull("support_tickets.assignee_platform_user_id");
    else if (filters.assignee === "me") query.where("support_tickets.assignee_platform_user_id", me);
    else if (typeof filters.assignee === "number") query.where("support_tickets.assignee_platform_user_id", filters.assignee);
    if (filters.tenant_id) query.where("support_tickets.tenant_id", filters.tenant_id);
    if (filters.tier) {
        const tier = filters.tier;
        query.whereIn("support_tickets.tenant_id", (sub) => {
            sub.from("tenants as tt").join("plans as pp", "pp.id", "tt.plan_id").where("pp.key", tier).select("tt.id");
        });
    }
    if (filters.tag) query.whereRaw("support_tickets.tags @> ARRAY[?]::text[]", [filters.tag]);
    if (filters.channel) query.where("support_tickets.channel", filters.channel);
    if (filters.emergency === true) query.where("support_tickets.impact", "shop_down");
    if (filters.sla === "breached") query.whereRaw(`${ACTIVE_DUE_SQL} <= now()`);
    if (filters.sla === "due_soon") query.whereRaw(`${ACTIVE_DUE_SQL} > now() AND support_tickets.sla_warned_at IS NOT NULL`);
    applyConsoleSearch(query, filters.q);
}

/** The inbox's default order (§3): the nearest SLA due first, then priority, never creation time. */
export function orderBySla(query: TicketQuery): void {
    query
        .orderByRaw(`${ACTIVE_DUE_SQL} ASC NULLS LAST`)
        .orderByRaw("CASE support_tickets.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END ASC")
        .orderBy("support_tickets.last_message_at", "desc");
}

/** A saved view's stored JSON as filters (unknown keys and bad values dropped). */
export function savedFilters(raw: unknown): ConsoleFilters {
    const source = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const out: ConsoleFilters = {};
    const strings = (value: unknown): string[] | undefined =>
        Array.isArray(value) ? value.filter((v): v is string => typeof v === "string").slice(0, 20) : undefined;
    if (strings(source.status)) out.status = strings(source.status) as TicketStatus[];
    if (strings(source.priority)) out.priority = strings(source.priority) as TicketPriority[];
    if (strings(source.category)) out.category = strings(source.category);
    if (strings(source.team)) out.team = strings(source.team);
    if (source.assignee === "none" || source.assignee === "me") out.assignee = source.assignee;
    else if (typeof source.assignee === "number" && Number.isSafeInteger(source.assignee)) out.assignee = source.assignee;
    if (typeof source.tenant_id === "number" && Number.isSafeInteger(source.tenant_id)) out.tenant_id = source.tenant_id;
    if (typeof source.tier === "string") out.tier = source.tier;
    if (typeof source.tag === "string") out.tag = source.tag;
    if (source.sla === "breached" || source.sla === "due_soon") out.sla = source.sla;
    if (typeof source.channel === "string") out.channel = source.channel;
    if (typeof source.q === "string") out.q = source.q;
    if (source.spam === true) out.spam = true;
    if (source.emergency === true) out.emergency = true;
    return out;
}

/** Operator names by id. */
export async function operatorNames(
    client: QueryClientContract,
    ids: Array<number | null | undefined>,
): Promise<Map<number, string>> {
    const wanted = [...new Set(ids.filter((id): id is number => typeof id === "number" && id > 0))];
    const out = new Map<number, string>();
    if (wanted.length === 0) return out;
    const rows = (await client.from("platform_users").whereIn("id", wanted).select("id", "name")) as Array<{
        id: number | string;
        name: string;
    }>;
    for (const row of rows) out.set(Number(row.id), row.name);
    return out;
}

/** Operator photos (the 64px rendition) by id; operators without one are left out. */
export async function operatorPhotos(
    client: QueryClientContract,
    ids: Array<number | null | undefined>,
): Promise<Map<number, string>> {
    const wanted = [...new Set(ids.filter((id): id is number => typeof id === "number" && id > 0))];
    const out = new Map<number, string>();
    if (wanted.length === 0) return out;
    const rows = (await client
        .from("platform_users")
        .whereIn("id", wanted)
        .whereNotNull("avatar")
        .select("id", "avatar")) as Array<{
        id: number | string;
        avatar: unknown;
    }>;
    for (const row of rows) {
        const url = avatarUrls(row.avatar)?.small;
        if (url) out.set(Number(row.id), url);
    }
    return out;
}

const num = (value: unknown): number | null => (value === null || value === undefined ? null : Number(value));

/** Shop refs (name, slug, plan key) by tenant id. */
async function shopRefs(client: QueryClientContract, tenantIds: number[]): Promise<Map<number, PlatformSupportShopRef>> {
    const out = new Map<number, PlatformSupportShopRef>();
    const wanted = [...new Set(tenantIds)];
    if (wanted.length === 0) return out;
    const rows = (await client
        .from("tenants as t")
        .leftJoin("plans as p", "p.id", "t.plan_id")
        .whereIn("t.id", wanted)
        .select("t.id", "t.name", "t.slug", "p.key as plan_key")) as Array<{
        id: number | string;
        name: string;
        slug: string;
        plan_key: string | null;
    }>;
    for (const row of rows)
        out.set(Number(row.id), { id: Number(row.id), name: row.name, slug: row.slug, plan_key: row.plan_key ?? null });
    return out;
}

/** Member names + roles of one shop. */
async function membersOf(
    client: QueryClientContract,
    tenantId: number,
    userIds: Array<number | null>,
): Promise<Map<number, PlatformSupportMember>> {
    const ids = [...new Set(userIds.filter((id): id is number => id !== null))];
    const out = new Map<number, PlatformSupportMember>();
    if (ids.length === 0) return out;
    const labels = await ActorDirectory.labels(tenantId, ids, client);
    const roles = (await client
        .from("users as u")
        .leftJoin("accounts as a", "a.id", "u.account_id")
        .where("u.tenant_id", tenantId)
        .whereIn("u.id", ids)
        .select("u.id", "u.role", client.raw("coalesce(u.avatar, a.avatar) as avatar"))) as Array<{
        id: number | string;
        role: string;
        avatar: unknown;
    }>;
    const roleOf = new Map(roles.map((row) => [Number(row.id), row]));
    for (const id of ids) {
        const label = labels.get(id);
        const row = roleOf.get(id);
        out.set(id, {
            user_id: id,
            name: label?.name ?? label?.label ?? null,
            role: row?.role ?? null,
            avatar_url: row ? (avatarUrls(row.avatar)?.small ?? null) : null,
        });
    }
    return out;
}

/** Inbox rows for a page of tickets (any shops), with presence dots. */
export async function consoleRows(tickets: SupportTicket[]): Promise<PlatformSupportTicketRow[]> {
    const client = admin();
    const shops = await shopRefs(
        client,
        tickets.map((t) => Number(t.tenantId)),
    );
    const byShop = new Map<number, Array<number | null>>();
    for (const ticket of tickets) {
        const list = byShop.get(Number(ticket.tenantId)) ?? [];
        list.push(num(ticket.requesterUserId));
        byShop.set(Number(ticket.tenantId), list);
    }
    const members = new Map<string, PlatformSupportMember>();
    for (const [tenantId, ids] of byShop) {
        for (const [id, member] of await membersOf(client, tenantId, ids)) members.set(`${tenantId}:${id}`, member);
    }
    const presences = await Promise.all(tickets.map((t) => consolePresence(Number(t.tenantId), Number(t.id))));
    const names = await operatorNames(client, [
        ...tickets.map((t) => num(t.assigneePlatformUserId)),
        ...presences.flat().map((p) => p.platform_user_id),
    ]);
    const photos = await operatorPhotos(
        client,
        tickets.map((t) => num(t.assigneePlatformUserId)),
    );
    return tickets.map((ticket, index) => {
        const tenantId = Number(ticket.tenantId);
        const assigneeId = num(ticket.assigneePlatformUserId);
        const requesterId = num(ticket.requesterUserId);
        return toPlatformTicketRow(ticket, {
            shop: shops.get(tenantId) ?? { id: tenantId, name: "", slug: "", plan_key: null },
            requester: requesterId === null ? null : (members.get(`${tenantId}:${requesterId}`) ?? null),
            assignee:
                assigneeId === null
                    ? null
                    : { id: assigneeId, name: names.get(assigneeId) ?? "", avatar_url: photos.get(assigneeId) ?? null },
            presence: toPresence(presences[index] ?? [], names),
        });
    });
}

/** Per-view counts (global, spam left out) plus the operator's unread badge. */
export async function viewCounts(me: number): Promise<Record<SystemView, number>> {
    const client = admin();
    const selects = SYSTEM_VIEWS.map((view) => {
        const { sql, bindings } = viewSql(view, me);
        return client.raw(`count(*) FILTER (WHERE ${sql})::int AS "${view}"`, bindings as never);
    });
    const row = (await client.from("support_tickets").where("spam", false).select(selects).first()) as Record<string, number>;
    const out = {} as Record<SystemView, number>;
    for (const view of SYSTEM_VIEWS) out[view] = Number(row?.[view] ?? 0);
    return out;
}

/** The overview's Support line: tickets past an SLA target, open urgent tickets, unassigned open tickets. */
export async function supportAttention(): Promise<{ breached: number; urgent: number; unassigned: number }> {
    const client = admin();
    const row = (await client
        .from("support_tickets")
        .where("spam", false)
        .whereNotIn("status", ["solved", "closed"])
        .select(
            client.raw(`count(*) FILTER (WHERE ${ACTIVE_DUE_SQL} <= now())::int AS breached`),
            client.raw("count(*) FILTER (WHERE priority = 'urgent')::int AS urgent"),
            client.raw("count(*) FILTER (WHERE assignee_platform_user_id IS NULL)::int AS unassigned"),
        )
        .first()) as { breached: number; urgent: number; unassigned: number } | null;
    return { breached: Number(row?.breached ?? 0), urgent: Number(row?.urgent ?? 0), unassigned: Number(row?.unassigned ?? 0) };
}

/** The console's polled badge: new mentions of `me` and tickets opened since the inbox was last looked at. */
export async function operatorBadge(me: number): Promise<{ mentions: number; new_tickets: number }> {
    const client = admin();
    const seen = (await client
        .from("platform_operator_availability")
        .where("platform_user_id", me)
        .select("mentions_read_at", "tickets_seen_at")
        .first()) as { mentions_read_at: Date | null; tickets_seen_at: Date | null } | null;
    const dayAgo = new Date(Date.now() - 86_400_000);
    const mentions = (await client
        .from("support_ticket_messages")
        .where("visibility", "internal")
        .whereRaw("mentions @> ARRAY[?]::bigint[]", [me])
        .whereNot("author_platform_user_id", me)
        .where("created_at", ">", seen?.mentions_read_at ?? dayAgo)
        .count("* as n")
        .first()) as { n: number | string } | null;
    const fresh = (await client
        .from("support_tickets")
        .where("spam", false)
        .where("created_at", ">", seen?.tickets_seen_at ?? dayAgo)
        .where((scope) => scope.whereNull("notify_operators_at").orWhere("notify_operators_at", "<=", new Date()))
        .count("* as n")
        .first()) as { n: number | string } | null;
    return { mentions: Number(mentions?.n ?? 0), new_tickets: Number(fresh?.n ?? 0) };
}

/** The ticket page payload, built inside the ticket's shop context. */
export async function consoleTicketDetail(ticket: SupportTicket): Promise<PlatformSupportTicket> {
    const trx = currentTrx();
    const tenantId = Number(currentTenantId());
    const ticketId = Number(ticket.id);
    const tenantKey = String(tenantId);

    const sources = (await trx
        .from("support_tickets")
        .where("tenant_id", tenantKey)
        .where("merged_into_id", ticketId)
        .orderBy("id", "asc")
        .select("id", "number")) as Array<{ id: number | string; number: number | string }>;
    const threadIds = [ticketId, ...sources.map((row) => Number(row.id))];
    const sourceNumber = new Map(sources.map((row) => [Number(row.id), Number(row.number)]));

    const messages = await SupportTicketMessage.query()
        .where("tenant_id", tenantKey)
        .whereIn("ticket_id", threadIds)
        .orderBy("created_at", "asc")
        .orderBy("id", "asc");
    const attachments = await SupportTicketAttachment.query()
        .where("tenant_id", tenantKey)
        .whereIn("ticket_id", threadIds)
        .whereNotNull("message_id")
        .orderBy("id", "asc");
    const events = await SupportTicketEvent.query()
        .where("tenant_id", tenantKey)
        .where("ticket_id", ticketId)
        .orderBy("id", "asc");
    const participants = await SupportTicketParticipant.query()
        .where("tenant_id", tenantKey)
        .where("ticket_id", ticketId)
        .orderBy("id", "asc");

    const members = await membersOf(trx, tenantId, [
        num(ticket.requesterUserId),
        ...messages.map((m) => num(m.authorUserId)),
        ...participants.map((p) => Number(p.userId)),
        ...events.filter((e) => e.actorKind === "member").map((e) => num(e.actorId)),
    ]);
    const presence = await consolePresence(tenantId, ticketId);
    const names = await operatorNames(trx, [
        num(ticket.assigneePlatformUserId),
        ...messages.map((m) => num(m.authorPlatformUserId)),
        ...events.filter((e) => e.actorKind === "operator").map((e) => num(e.actorId)),
        ...presence.map((p) => p.platform_user_id),
    ]);
    const photos = await operatorPhotos(trx, [
        num(ticket.assigneePlatformUserId),
        ...messages.map((m) => num(m.authorPlatformUserId)),
    ]);
    const shops = await shopRefs(trx, [tenantId]);
    const refs = await resolveRefs(trx, tenantId, storedRefs(ticket.linkedRefs));

    const linkIds = [num(ticket.followupOfId), num(ticket.mergedIntoId)].filter((id): id is number => id !== null);
    const linkRows = (
        linkIds.length === 0
            ? []
            : await trx.from("support_tickets").where("tenant_id", tenantKey).whereIn("id", linkIds).select("id", "number")
    ) as Array<{ id: number | string; number: number | string }>;
    const numberOf = new Map(linkRows.map((row) => [Number(row.id), Number(row.number)]));
    const followups = (await trx
        .from("support_tickets")
        .where("tenant_id", tenantKey)
        .where("followup_of_id", ticketId)
        .orderBy("id", "asc")
        .select("id", "number")) as Array<{ id: number | string; number: number | string }>;
    const incident = ticket.incidentId
        ? ((await trx
              .from("support_incidents")
              .where("id", Number(ticket.incidentId))
              .select("id", "title", "status")
              .first()) as {
              id: number | string;
              title: string;
              status: string;
          } | null)
        : null;
    const feature = ticket.featureRequestId
        ? ((await trx
              .from("support_feature_requests")
              .where("id", Number(ticket.featureRequestId))
              .select("id", "title", "status", "votes_count")
              .first()) as { id: number | string; title: string; status: string; votes_count: number } | null)
        : null;

    const byMessage = new Map<number, SupportTicketAttachment[]>();
    for (const attachment of attachments) {
        const key = Number(attachment.messageId);
        byMessage.set(key, [...(byMessage.get(key) ?? []), attachment]);
    }
    const typing = await memberTyping(tenantId, ticketId);
    const latestPublic = messages
        .filter((m) => m.visibility === "public" && Number(m.ticketId) === ticketId)
        .reduce((max, m) => Math.max(max, Number(m.id)), 0);
    const requesterId = num(ticket.requesterUserId);
    const assigneeId = num(ticket.assigneePlatformUserId);
    const link = (id: number | null) => (id === null ? null : { id, number: numberOf.get(id) ?? 0 });

    return toPlatformTicket(ticket, {
        shop: shops.get(tenantId) ?? { id: tenantId, name: "", slug: "", plan_key: null },
        requester: requesterId === null ? null : (members.get(requesterId) ?? null),
        assignee:
            assigneeId === null
                ? null
                : { id: assigneeId, name: names.get(assigneeId) ?? "", avatar_url: photos.get(assigneeId) ?? null },
        presence: toPresence(presence, names),
        refs,
        followup_of: link(num(ticket.followupOfId)),
        merged_into: link(num(ticket.mergedIntoId)),
        merged_from: sources.map((row) => ({ id: Number(row.id), number: Number(row.number) })),
        followups: followups.map((row) => ({ id: Number(row.id), number: Number(row.number) })),
        incident: incident ? { id: Number(incident.id), title: incident.title, status: incident.status } : null,
        feature_request: feature
            ? { id: Number(feature.id), title: feature.title, status: feature.status, votes_count: Number(feature.votes_count) }
            : null,
        participants: participants.map((p) => ({
            ...(members.get(Number(p.userId)) ?? { user_id: Number(p.userId), name: null, role: null, avatar_url: null }),
            participant_role: p.role,
            last_read_message_id: num(p.lastReadMessageId),
        })),
        messages: messages.map((message) => {
            const agentId = num(message.authorPlatformUserId);
            const memberId = num(message.authorUserId);
            const agent: PlatformSupportOperatorRef | null =
                agentId === null
                    ? null
                    : { id: agentId, name: names.get(agentId) ?? "", avatar_url: photos.get(agentId) ?? null };
            return toPlatformMessage(message, {
                member:
                    memberId === null
                        ? null
                        : (members.get(memberId) ?? { user_id: memberId, name: null, role: null, avatar_url: null }),
                agent,
                attachments: byMessage.get(Number(message.id)) ?? [],
                mergedFromNumber: sourceNumber.get(Number(message.ticketId)) ?? null,
            });
        }),
        events: events.map((event) => {
            const actor = num(event.actorId);
            let name: string | null = null;
            if (actor !== null && event.actorKind === "operator") name = names.get(actor) ?? null;
            if (actor !== null && event.actorKind === "member") name = members.get(actor)?.name ?? null;
            return toPlatformEvent(event, name);
        }),
        member_typing: typing ? { user_id: typing.user_id, name: typing.name } : null,
        latest_public_message_id: latestPublic,
    });
}
