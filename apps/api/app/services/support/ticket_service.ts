import type { HttpContext } from "@adonisjs/core/http";
import logger from "@adonisjs/core/services/logger";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";

import { SupportRuleException } from "#exceptions/domain_exceptions";
import SupportTicket from "#models/support_ticket";
import SupportTicketAttachment from "#models/support_ticket_attachment";
import SupportTicketEvent from "#models/support_ticket_event";
import SupportTicketMessage from "#models/support_ticket_message";
import SupportTicketParticipant from "#models/support_ticket_participant";
import type User from "#models/user";
import { recordAudit } from "#services/admin_audit_log_service";
import { sanitizeContext } from "#services/support/context_capture";
import { FALLBACK_CATEGORY_KEY, FALLBACK_TEAM_KEY } from "#services/support/defaults";
import { type LinkedRef, validateRefs } from "#services/support/linked_refs";
import { applyTransition, loadSlaRuntime, recomputeDues, stampNewTicketDues } from "#services/support/sla_service";
import { loadTopics, type SupportTopic } from "#services/support/support_catalog";
import { attachToMessage, claimablePending, deleteObjectsAfterCommit } from "#services/support/ticket_attachments";
import { revokeTicketImpersonation } from "#services/support/ticket_impersonation";
import { nudgeTicket } from "#services/support/ticket_live";
import { dispatchSupportNotify, supportNotifyConfig } from "#services/support/ticket_notifier";
import {
    bodyProblem,
    bumpPriority,
    buildSearchText,
    CSAT_SCORES,
    csatChangeable,
    deriveSubject,
    EMERGENCY_LOOKBACK_DAYS,
    isOpenStatus,
    plainTextOf,
    priorityForImpact,
    SUPPORT_LIMITS,
    type TicketChannel,
    type TicketEvent,
    type TicketEventKind,
    type TicketImpact,
    ticketBodyInvalid,
    ticketClosed,
    ticketCsatRefused,
    ticketLimit,
    TicketTransitionError,
    ticketTransitionRefused,
    transition,
    transitionErrorToException,
} from "#services/support/ticket_rules";
import { inferTopic } from "#services/support/topic_inference";
import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * Raayti Support's shop-side writes (`docs/support.md` §2, §5): open a ticket (or a follow-up of a
 * closed one), reply, mark solved, escalate, rate, share / CC / grant temporary access, mark read,
 * and undo a ticket inside its 5-second window. Every write rides the request transaction, moves the
 * status only through `transition()`, keeps the SLA columns in step (`sla_service`), appends a
 * timeline event, audits on the shop log, nudges the ticket's live channel and queues notifications
 * after commit. Same-value updates write nothing.
 */

const now = () => new Date();
const at = (value: Date) => DateTime.fromJSDate(value).toUTC();
const tenant = () => String(currentTenantId());

/** Who is acting: the member and how the request came in. */
interface Actor {
    user: User;
    channel: TicketChannel;
}

function actorOf(ctx: HttpContext): Actor {
    return { user: ctx.auth.getUserOrFail(), channel: ctx.mcp ? "mcp" : "dashboard" };
}

/** Appends one timeline event. */
export async function writeEvent(
    ticketId: number,
    kind: TicketEventKind,
    input: {
        from?: unknown;
        to?: unknown;
        actorKind: "member" | "operator" | "system";
        actorId: number | null;
        payload?: Record<string, unknown>;
        internal?: boolean;
    },
): Promise<void> {
    await SupportTicketEvent.create({
        ticketId,
        kind,
        fromValue: input.from ?? null,
        toValue: input.to ?? null,
        actorKind: input.actorKind,
        actorId: input.actorId,
        payload: input.payload ?? {},
        internal: input.internal ?? false,
    });
}

/**
 * A reopened ticket goes back to the operator who had it only while they are available: an operator
 * marked «غایب» leaves it unassigned, so it shows in «بدون مسئول» and «بعدی» picks it up.
 */
export async function releaseAwayAssignee(client: TransactionClientContract, ticket: SupportTicket): Promise<void> {
    if (ticket.assigneePlatformUserId === null) return;
    const row = (await client
        .from("platform_operator_availability")
        .where("platform_user_id", Number(ticket.assigneePlatformUserId))
        .select("away")
        .first()) as { away: boolean } | null;
    if (row?.away) ticket.assigneePlatformUserId = null;
}

/** Re-folds the ticket's search text from its subject and every public message. */
export async function refreshSearchText(ticket: SupportTicket): Promise<void> {
    const bodies = await SupportTicketMessage.query()
        .where("tenant_id", tenant())
        .where("ticket_id", Number(ticket.id))
        .where("visibility", "public")
        .orderBy("id", "asc")
        .select("body");
    ticket.searchText = buildSearchText({
        number: Number(ticket.number),
        subject: ticket.subject,
        bodies: bodies.map((row) => row.body),
    });
}

function assertBody(ctx: HttpContext | null, body: string, min: number): void {
    const problem = bodyProblem(body, { min });
    if (problem) throw ticketBodyInvalid(ctx, problem);
}

/** 422 `E_SUPPORT_CC`: a CC that is not a live member of the shop (or too many). */
function ccInvalid(ctx: HttpContext | null, userId: number | null): SupportRuleException {
    const message = ctx
        ? ctx.i18n.t("messages.support.errors.cc_invalid", {}, "Only members of this shop can be added.")
        : "Only members of this shop can be added.";
    return new SupportRuleException("E_SUPPORT_CC", message, 422, { user_id: userId, max: SUPPORT_LIMITS.ccMax });
}

/** The CC list a write may set: live members of this shop, never the requester, deduplicated, capped. */
async function validCc(
    ctx: HttpContext | null,
    trx: TransactionClientContract,
    ids: readonly number[],
    requesterId: number | null,
): Promise<number[]> {
    const unique = [...new Set(ids.filter((id) => id !== requesterId))];
    if (unique.length > SUPPORT_LIMITS.ccMax) throw ccInvalid(ctx, null);
    if (unique.length === 0) return [];
    const rows = (await trx
        .from("users")
        .where("tenant_id", tenant())
        .whereIn("id", unique)
        .whereIn("role", ["owner", "admin", "staff"])
        .whereNull("deleted_at")
        .select("id")) as Array<{ id: number | string }>;
    const found = new Set(rows.map((row) => Number(row.id)));
    const missing = unique.find((id) => !found.has(id));
    if (missing !== undefined) throw ccInvalid(ctx, missing);
    return unique;
}

/** A topic's answered fields: only the topic's own keys, short strings, at most three. */
function cleanFields(topic: SupportTopic | null, fields: Record<string, unknown> | null | undefined): Record<string, string> {
    if (!topic || !fields) return {};
    const out: Record<string, string> = {};
    for (const field of topic.fields.slice(0, SUPPORT_LIMITS.fieldsMax)) {
        const value = fields[field.key];
        if (typeof value === "string" && value.trim().length > 0) out[field.key] = [...value.trim()].slice(0, 500).join("");
        else if (typeof value === "number" && Number.isFinite(value)) out[field.key] = String(value);
    }
    return out;
}

/** The subject a member typed (cleaned, capped), else the one the body implies. */
function subjectOf(input: string | null | undefined, body: string): string {
    const typed = (input ?? "").replace(/\s+/g, " ").trim();
    if (typed.length > 0) return [...typed].slice(0, SUPPORT_LIMITS.subjectMax).join("");
    return deriveSubject(body) || "—";
}

/** 429 when the member or the shop has used the day's new-ticket budget. */
async function assertCreateBudget(ctx: HttpContext | null, userId: number): Promise<void> {
    const since = DateTime.utc().minus({ hours: 24 }).toSQL()!;
    const counts = (await currentTrx()
        .from("support_tickets")
        .where("tenant_id", tenant())
        .where("created_at", ">", since)
        .select(
            currentTrx().raw("count(*) as shop"),
            currentTrx().raw("count(*) filter (where requester_user_id = ?) as mine", [userId]),
        )
        .first()) as { shop: number | string; mine: number | string };
    if (Number(counts.mine) >= SUPPORT_LIMITS.ticketsPerMemberPerDay)
        throw ticketLimit(ctx, "member", SUPPORT_LIMITS.ticketsPerMemberPerDay);
    if (Number(counts.shop) >= SUPPORT_LIMITS.ticketsPerShopPerDay)
        throw ticketLimit(ctx, "shop", SUPPORT_LIMITS.ticketsPerShopPerDay);
}

export interface CreateTicketInput {
    body: string;
    subject?: string | null;
    categoryKey?: string | null;
    impact?: TicketImpact | null;
    fields?: Record<string, unknown> | null;
    linkedRefs?: LinkedRef[];
    context?: unknown;
    attachmentIds?: number[];
    sharedWithShop?: boolean;
    ccUserIds?: number[];
    accessGrant?: boolean;
    /** The closed ticket this one follows up (the follow-up route). */
    followupOf?: SupportTicket | null;
}

/** Opens a ticket for the signed-in member. */
export async function createTicket(ctx: HttpContext, input: CreateTicketInput): Promise<SupportTicket> {
    const { user, channel } = actorOf(ctx);
    const userId = Number(user.id);
    const trx = currentTrx();
    const moment = now();
    assertBody(ctx, input.body, SUPPORT_LIMITS.bodyMin);
    await assertCreateBudget(ctx, userId);

    const topics = await loadTopics(trx);
    const context = sanitizeContext(input.context);
    let topic = input.categoryKey ? (topics.find((t) => t.key === input.categoryKey) ?? null) : null;
    if (!topic && !input.categoryKey) {
        const guess = inferTopic(input.body, context.page ?? null, topics);
        topic = guess.key ? (topics.find((t) => t.key === guess.key) ?? null) : null;
    }
    topic ??= topics.find((t) => t.key === FALLBACK_CATEGORY_KEY) ?? null;
    const categoryKey = topic?.key ?? FALLBACK_CATEGORY_KEY;
    const priority = input.impact ? priorityForImpact(input.impact) : (topic?.defaultPriority ?? "normal");
    const refs = await validateRefs(ctx, trx, currentTenantId(), input.linkedRefs ?? []);
    const cc = await validCc(ctx, trx, input.ccUserIds ?? [], userId);
    const pending = await claimablePending(ctx, input.attachmentIds ?? [], { kind: "member", id: userId });

    const numberRow = (await trx.rawQuery("SELECT nextval('support_ticket_number_seq') AS n")).rows[0] as { n: string | number };
    const number = Number(numberRow.n);
    const subject = subjectOf(input.subject, input.body);
    const runtime = await loadSlaRuntime(trx, currentTenantId());

    const ticket = new SupportTicket();
    ticket.number = number;
    ticket.requesterUserId = userId;
    ticket.requesterAccountId = user.accountId ?? null;
    ticket.subject = subject;
    ticket.categoryKey = categoryKey;
    ticket.fields = cleanFields(topic, input.fields);
    ticket.linkedRefs = refs;
    ticket.context = context as Record<string, unknown>;
    ticket.priority = priority;
    ticket.impact = input.impact ?? null;
    ticket.status = "new";
    ticket.teamKey = topic?.defaultTeam ?? FALLBACK_TEAM_KEY;
    ticket.tags = [];
    ticket.channel = channel;
    ticket.sharedWithShop = input.sharedWithShop ?? true;
    ticket.accessGrantedUntil = input.accessGrant ? at(moment).plus({ hours: SUPPORT_LIMITS.accessGrantHours }) : null;
    ticket.followupOfId = input.followupOf ? Number(input.followupOf.id) : null;
    ticket.lastMessageAt = at(moment);
    ticket.lastCustomerMessageAt = at(moment);
    ticket.notifyOperatorsAt = at(new Date(moment.getTime() + supportNotifyConfig.undoWindowMs));
    ticket.searchText = buildSearchText({ number, subject, bodies: [input.body] });
    ticket.createdAt = at(moment);
    stampNewTicketDues(ticket, runtime, moment);
    await ticket.save();
    const ticketId = Number(ticket.id);

    const message = await SupportTicketMessage.create({
        ticketId,
        authorKind: "member",
        authorUserId: userId,
        authorPlatformUserId: null,
        visibility: "public",
        body: input.body,
        bodyText: plainTextOf(input.body),
        source: channel,
        mentions: [],
    });
    await attachToMessage(ctx, trx, pending, ticketId, Number(message.id));

    await SupportTicketParticipant.create({ ticketId, userId, role: "requester", lastReadMessageId: Number(message.id) });
    for (const ccId of cc) await SupportTicketParticipant.create({ ticketId, userId: ccId, role: "cc" });

    await writeEvent(ticketId, "created", {
        actorKind: "member",
        actorId: userId,
        to: "new",
        payload: {
            channel,
            category: categoryKey,
            priority,
            followup_of: input.followupOf ? Number(input.followupOf.number) : null,
        },
    });
    if (ticket.accessGrantedUntil) {
        await writeEvent(ticketId, "access_granted", {
            actorKind: "member",
            actorId: userId,
            to: ticket.accessGrantedUntil.toISO(),
        });
    }
    if (input.followupOf) {
        await writeEvent(Number(input.followupOf.id), "followup", {
            actorKind: "member",
            actorId: userId,
            payload: { ticket_id: ticketId, number },
        });
    }
    await recordAudit({
        ctx,
        action: input.followupOf ? "support.ticket.followup" : "support.ticket.create",
        entityKind: "support_ticket",
        entityId: ticketId,
        payload: {
            number,
            category: categoryKey,
            priority,
            attachments: pending.length,
            cc: cc.length,
            ...(input.impact === "shop_down" ? { emergency: true } : {}),
        },
        trx,
    });
    if (input.impact === "shop_down" && !input.followupOf) await logEmergency(ticketId, number, userId);
    if (priority === "urgent") {
        dispatchSupportNotify(
            { kind: "operators", tenantId: Number(currentTenantId()), ticketId, reason: "urgent_ticket" },
            supportNotifyConfig.undoWindowMs,
        );
    }
    if (input.followupOf) nudgeTicket(Number(input.followupOf.id));
    return ticket;
}

/**
 * A member flagged «the shop is down» (the one emergency path the start page offers): logged with
 * how often this shop did so lately, so misuse shows up in the logs as well as in the console's
 * «اضطراری از طرف فروشگاه» filter.
 */
async function logEmergency(ticketId: number, number: number, userId: number): Promise<void> {
    const since = DateTime.utc().minus({ days: EMERGENCY_LOOKBACK_DAYS });
    const row = await SupportTicket.query()
        .where("impact", "shop_down")
        .where("created_at", ">=", since.toSQL()!)
        .count("* as total")
        .first();
    logger.warn(
        {
            tenant_id: Number(currentTenantId()),
            ticket_id: ticketId,
            ticket_number: number,
            member_id: userId,
            emergencies_last_30_days: Number(row?.$extras.total ?? 0),
        },
        "support: a shop flagged an emergency",
    );
}

/** Opens a follow-up of a closed ticket, copying its topic, impact, fields, refs, context, sharing and CC. */
export async function createFollowup(
    ctx: HttpContext,
    original: SupportTicket,
    input: { body: string; attachmentIds?: number[] },
): Promise<SupportTicket> {
    if (original.status !== "closed") throw ticketTransitionRefused(ctx, original.status);
    const cc = await SupportTicketParticipant.query()
        .where("tenant_id", tenant())
        .where("ticket_id", Number(original.id))
        .where("role", "cc")
        .select("user_id");
    return createTicket(ctx, {
        body: input.body,
        subject: original.subject,
        categoryKey: original.categoryKey,
        impact: original.impact,
        fields: original.fields,
        linkedRefs: (original.linkedRefs ?? []) as LinkedRef[],
        context: original.context,
        attachmentIds: input.attachmentIds,
        sharedWithShop: original.sharedWithShop,
        ccUserIds: cc.map((row) => Number(row.userId)),
        followupOf: original,
    });
}

/** Runs the state machine, mapping a refused move to its HTTP error. */
function move(ctx: HttpContext | null, ticket: SupportTicket, event: TicketEvent) {
    try {
        return transition(
            {
                status: ticket.status,
                firstRespondedAt: ticket.firstRespondedAt?.toJSDate() ?? null,
                nextResponseDueAt: ticket.nextResponseDueAt?.toJSDate() ?? null,
                solvedAt: ticket.solvedAt?.toJSDate() ?? null,
            },
            event,
        );
    } catch (error) {
        if (error instanceof TicketTransitionError) throw transitionErrorToException(ctx, error, Number(ticket.id));
        throw error;
    }
}

/** Adds `userId` as a CC when they write on a ticket they were not on (so they hear the answer). */
async function ensureParticipant(ticketId: number, userId: number): Promise<SupportTicketParticipant> {
    const existing = await SupportTicketParticipant.query()
        .where("tenant_id", tenant())
        .where("ticket_id", ticketId)
        .where("user_id", userId)
        .first();
    if (existing) return existing;
    return SupportTicketParticipant.create({ ticketId, userId, role: "cc" });
}

/** A member's public reply. Reopens a solved ticket; a closed one answers 409 (start a follow-up). */
export async function replyAsMember(
    ctx: HttpContext,
    ticket: SupportTicket,
    input: { body: string; attachmentIds?: number[] },
): Promise<SupportTicketMessage> {
    const { user, channel } = actorOf(ctx);
    const userId = Number(user.id);
    const ticketId = Number(ticket.id);
    const trx = currentTrx();
    if (ticket.status === "closed") throw ticketClosed(ctx, ticketId);
    assertBody(ctx, input.body, 1);
    const pending = await claimablePending(ctx, input.attachmentIds ?? [], { kind: "member", id: userId });
    const result = move(ctx, ticket, { kind: "member_reply" });
    const moment = now();
    const runtime = await loadSlaRuntime(trx, currentTenantId());

    const message = await SupportTicketMessage.create({
        ticketId,
        authorKind: "member",
        authorUserId: userId,
        authorPlatformUserId: null,
        visibility: "public",
        body: input.body,
        bodyText: plainTextOf(input.body),
        source: channel,
        mentions: [],
    });
    await attachToMessage(ctx, trx, pending, ticketId, Number(message.id));

    applyTransition(ticket, result, runtime, moment);
    if (result.effects.reopen) await releaseAwayAssignee(trx, ticket);
    ticket.lastMessageAt = at(moment);
    ticket.lastCustomerMessageAt = at(moment);
    if (result.changed) ticket.version += 1;
    await refreshSearchText(ticket);
    await ticket.save();

    const participant = await ensureParticipant(ticketId, userId);
    participant.lastReadMessageId = Number(message.id);
    await participant.save();

    if (result.changed) {
        await writeEvent(ticketId, "status", { from: result.from, to: result.to, actorKind: "member", actorId: userId });
    }
    if (result.effects.reopen) {
        await writeEvent(ticketId, "reopened", {
            actorKind: "member",
            actorId: userId,
            payload: { count: ticket.reopenedCount },
        });
    }
    await recordAudit({
        ctx,
        action: "support.ticket.reply",
        entityKind: "support_ticket",
        entityId: ticketId,
        payload: {
            number: Number(ticket.number),
            message_id: Number(message.id),
            attachments: pending.length,
            reopened: result.effects.reopen,
        },
        trx,
    });
    nudgeTicket(ticketId);
    return message;
}

/** «مشکلم حل شد»: the member marks the ticket solved (no-op when it already is). */
export async function solveAsMember(ctx: HttpContext, ticket: SupportTicket): Promise<boolean> {
    const userId = Number(ctx.auth.getUserOrFail().id);
    if (ticket.status === "solved") return false;
    const result = move(ctx, ticket, { kind: "member_solve" });
    const runtime = await loadSlaRuntime(currentTrx(), currentTenantId());
    applyTransition(ticket, result, runtime, now());
    ticket.version += 1;
    await ticket.save();
    await writeEvent(Number(ticket.id), "status", {
        from: result.from,
        to: result.to,
        actorKind: "member",
        actorId: userId,
        payload: { by: "member" },
    });
    await recordAudit({
        ctx,
        action: "support.ticket.solve",
        entityKind: "support_ticket",
        entityId: ticket.id,
        payload: { number: Number(ticket.number) },
        trx: currentTrx(),
    });
    nudgeTicket(Number(ticket.id));
    return true;
}

/**
 * «درخواست سرپرست»: flags the ticket for a lead, bumps the priority one step and re-runs the dues
 * on the new priority (never backdating a breach). Only once per ticket; a second call is a no-op.
 */
export async function escalateAsMember(ctx: HttpContext, ticket: SupportTicket, reason: string | null): Promise<boolean> {
    const userId = Number(ctx.auth.getUserOrFail().id);
    if (!isOpenStatus(ticket.status)) throw ticketTransitionRefused(ctx, ticket.status);
    if (ticket.escalatedAt) return false;
    const before = ticket.priority;
    ticket.escalatedAt = at(now());
    ticket.priority = bumpPriority(before);
    if (ticket.priority !== before) recomputeDues(ticket, await loadSlaRuntime(currentTrx(), currentTenantId()));
    ticket.version += 1;
    await ticket.save();
    const ticketId = Number(ticket.id);
    const cleanReason = reason ? [...reason.trim()].slice(0, 500).join("") : null;
    await writeEvent(ticketId, "escalated", { actorKind: "member", actorId: userId, payload: { reason: cleanReason } });
    if (ticket.priority !== before) {
        await writeEvent(ticketId, "priority", { from: before, to: ticket.priority, actorKind: "member", actorId: userId });
    }
    await recordAudit({
        ctx,
        action: "support.ticket.escalate",
        entityKind: "support_ticket",
        entityId: ticketId,
        payload: { number: Number(ticket.number), from: before, to: ticket.priority },
        trx: currentTrx(),
    });
    dispatchSupportNotify({ kind: "operators", tenantId: Number(currentTenantId()), ticketId, reason: "escalated" });
    nudgeTicket(ticketId);
    return true;
}

export type CsatFace = keyof typeof CSAT_SCORES;

/**
 * The member's rating «عالی / معمولی / ناراضی» on a solved (or since closed) ticket, changeable for
 * {@link SUPPORT_LIMITS.csatChangeDays} days and credited to the solving operator. «ناراضی» alerts
 * the leads. The same face and comment again is a no-op.
 */
export async function rateTicket(
    ctx: HttpContext,
    ticket: SupportTicket,
    input: { face: CsatFace; comment: string | null },
): Promise<{ changed: boolean; offerReopen: boolean }> {
    const userId = Number(ctx.auth.getUserOrFail().id);
    if (!ticket.solvedAt || (ticket.status !== "solved" && ticket.status !== "closed") || ticket.mergedIntoId) {
        throw ticketCsatRefused(ctx, "not_solved");
    }
    const since = (ticket.csatFirstAt ?? ticket.solvedAt).toJSDate();
    if (!csatChangeable(since, now())) throw ticketCsatRefused(ctx, "window");
    const score = CSAT_SCORES[input.face];
    const comment = input.comment ? [...input.comment.trim()].slice(0, 1000).join("") || null : null;
    const offerReopen = score === CSAT_SCORES.unhappy && ticket.status === "solved";
    if (ticket.csatScore === score && (ticket.csatComment ?? null) === comment) return { changed: false, offerReopen };
    const previous = ticket.csatScore;
    const moment = at(now());
    ticket.csatScore = score;
    ticket.csatComment = comment;
    ticket.csatAt = moment;
    ticket.csatFirstAt ??= moment;
    ticket.csatOperatorId ??= ticket.assigneePlatformUserId ?? ticket.lastAssigneePlatformUserId ?? null;
    await ticket.save();
    await writeEvent(Number(ticket.id), "csat", { from: previous, to: score, actorKind: "member", actorId: userId });
    await recordAudit({
        ctx,
        action: "support.ticket.csat",
        entityKind: "support_ticket",
        entityId: ticket.id,
        payload: { number: Number(ticket.number), score },
        trx: currentTrx(),
    });
    if (score === CSAT_SCORES.unhappy && previous !== score) {
        dispatchSupportNotify({
            kind: "operators",
            tenantId: Number(currentTenantId()),
            ticketId: Number(ticket.id),
            reason: "csat_unhappy",
        });
    }
    nudgeTicket(Number(ticket.id));
    return { changed: true, offerReopen };
}

export interface TicketUpdateInput {
    sharedWithShop?: boolean;
    ccUserIds?: number[];
    accessGrant?: boolean;
    /** The caller's own mute of this ticket's notices (a participant only; personal, not audited). */
    muted?: boolean;
}

/** 403 `E_SUPPORT_NOT_REQUESTER`: only the requester (or an owner / admin) changes this. */
function notRequester(ctx: HttpContext | null): SupportRuleException {
    const message = ctx
        ? ctx.i18n.t("messages.support.errors.not_requester", {}, "Only the person who opened this ticket can change this.")
        : "Only the person who opened this ticket can change this.";
    return new SupportRuleException("E_SUPPORT_NOT_REQUESTER", message, 403);
}

/**
 * Sharing, CC and temporary panel access (`docs/support.md` §2 step 9, "Visibility and sharing").
 * The requester changes all three; an owner or admin may also change sharing and CC and revoke
 * access, but only the requester grants it (the console then signs in as the requester). Each field
 * that equals the stored value is skipped; a PATCH that changes nothing writes nothing.
 */
export async function updateTicket(
    ctx: HttpContext,
    ticket: SupportTicket,
    input: TicketUpdateInput,
    viewAll: boolean,
): Promise<boolean> {
    const userId = Number(ctx.auth.getUserOrFail().id);
    const ticketId = Number(ticket.id);
    const isRequester = Number(ticket.requesterUserId) === userId;
    const trx = currentTrx();
    const changes: Record<string, unknown> = {};

    if (input.sharedWithShop !== undefined && input.sharedWithShop !== ticket.sharedWithShop) {
        if (!isRequester && !viewAll) throw notRequester(ctx);
        await writeEvent(ticketId, "shared", {
            from: ticket.sharedWithShop,
            to: input.sharedWithShop,
            actorKind: "member",
            actorId: userId,
        });
        ticket.sharedWithShop = input.sharedWithShop;
        changes.shared_with_shop = input.sharedWithShop;
    }

    if (input.ccUserIds !== undefined) {
        const wanted = await validCc(
            ctx,
            trx,
            input.ccUserIds,
            ticket.requesterUserId === null ? null : Number(ticket.requesterUserId),
        );
        const current = await SupportTicketParticipant.query()
            .where("tenant_id", tenant())
            .where("ticket_id", ticketId)
            .where("role", "cc");
        const currentIds = new Set(current.map((row) => Number(row.userId)));
        const wantedIds = new Set(wanted);
        const added = wanted.filter((id) => !currentIds.has(id));
        const removed = current.filter((row) => !wantedIds.has(Number(row.userId)));
        if (added.length > 0 || removed.length > 0) {
            if (!isRequester && !viewAll) throw notRequester(ctx);
            for (const row of removed) await row.delete();
            for (const id of added) {
                await SupportTicketParticipant.updateOrCreate({ ticketId, userId: id }, { ticketId, userId: id, role: "cc" });
            }
            await writeEvent(ticketId, "cc", {
                actorKind: "member",
                actorId: userId,
                payload: { added, removed: removed.map((row) => Number(row.userId)) },
            });
            changes.cc = { added, removed: removed.map((row) => Number(row.userId)) };
        }
    }

    if (input.accessGrant !== undefined) {
        const active = ticket.accessGrantedUntil !== null && ticket.accessGrantedUntil.toMillis() > Date.now();
        if (input.accessGrant && !active) {
            if (!isRequester) throw notRequester(ctx);
            if (!isOpenStatus(ticket.status)) throw ticketTransitionRefused(ctx, ticket.status);
            ticket.accessGrantedUntil = at(now()).plus({ hours: SUPPORT_LIMITS.accessGrantHours });
            await writeEvent(ticketId, "access_granted", {
                actorKind: "member",
                actorId: userId,
                to: ticket.accessGrantedUntil.toISO(),
            });
            changes.access_granted_until = ticket.accessGrantedUntil.toISO();
        } else if (!input.accessGrant && active) {
            if (!isRequester && !viewAll) throw notRequester(ctx);
            ticket.accessGrantedUntil = null;
            await revokeTicketImpersonation(ticketId, currentTrx());
            await writeEvent(ticketId, "access_revoked", { actorKind: "member", actorId: userId });
            changes.access_granted_until = null;
        }
    }

    let muteChanged = false;
    if (input.muted !== undefined) {
        const participant = await SupportTicketParticipant.query()
            .where("tenant_id", tenant())
            .where("ticket_id", ticketId)
            .where("user_id", userId)
            .first();
        if (participant && participant.notifyMuted !== input.muted) {
            participant.notifyMuted = input.muted;
            await participant.save();
            muteChanged = true;
        }
    }

    if (Object.keys(changes).length === 0) return muteChanged;
    await ticket.save();
    await recordAudit({
        ctx,
        action: "support.ticket.update",
        entityKind: "support_ticket",
        entityId: ticketId,
        payload: { number: Number(ticket.number), ...changes },
        trx,
    });
    nudgeTicket(ticketId);
    return true;
}

/** The newest public message id of a ticket (0 when there is none). */
export async function latestPublicMessageId(ticketId: number): Promise<number> {
    const row = (await currentTrx()
        .from("support_ticket_messages")
        .where("tenant_id", tenant())
        .where("ticket_id", ticketId)
        .where("visibility", "public")
        .max("id as id")
        .first()) as { id: number | string | null } | null;
    return Number(row?.id ?? 0);
}

/**
 * Marks the thread read up to `upTo` (default: the newest public message) for a participant; the
 * position only moves forward. A member who only views a shared ticket has no position to move.
 */
export async function markRead(
    ctx: HttpContext,
    ticket: SupportTicket,
    upTo: number | null,
    opts: { readOnly?: boolean } = {},
): Promise<number | null> {
    const userId = Number(ctx.auth.getUserOrFail().id);
    const participant = await SupportTicketParticipant.query()
        .where("tenant_id", tenant())
        .where("ticket_id", Number(ticket.id))
        .where("user_id", userId)
        .first();
    if (!participant) return null;
    const latest = await latestPublicMessageId(Number(ticket.id));
    const target = Math.min(upTo ?? latest, latest);
    const current = Number(participant.lastReadMessageId ?? 0);
    if (target <= current || opts.readOnly) return current;
    participant.lastReadMessageId = target;
    await participant.save();
    nudgeTicket(Number(ticket.id), "read");
    return target;
}

/** 409 `E_TICKET_UNDO_EXPIRED`: the undo window has passed (operators already know). */
function undoExpired(ctx: HttpContext | null): SupportRuleException {
    const message = ctx
        ? ctx.i18n.t("messages.support.errors.undo_expired", {}, "It's too late to cancel this ticket.")
        : "It's too late to cancel this ticket.";
    return new SupportRuleException("E_TICKET_UNDO_EXPIRED", message, 409, { seconds: SUPPORT_LIMITS.undoWindowSeconds });
}

/**
 * «لغو ارسال»: deletes a ticket its requester sent a moment ago, before operators were told (the
 * undo window). Only a ticket with its first message alone can go; its attachments leave with it.
 */
export async function cancelPending(ctx: HttpContext, ticket: SupportTicket): Promise<void> {
    const userId = Number(ctx.auth.getUserOrFail().id);
    if (Number(ticket.requesterUserId) !== userId) throw notRequester(ctx);
    const deadline = ticket.notifyOperatorsAt?.toMillis() ?? 0;
    if (deadline <= Date.now()) throw undoExpired(ctx);
    const messages = await SupportTicketMessage.query()
        .where("tenant_id", tenant())
        .where("ticket_id", Number(ticket.id))
        .count("* as total")
        .first();
    if (Number(messages?.$extras.total ?? 0) > 1) throw undoExpired(ctx);
    const keys = (
        await SupportTicketAttachment.query()
            .where("tenant_id", tenant())
            .where("ticket_id", Number(ticket.id))
            .select("disk_key")
    ).map((row) => row.diskKey);
    const trx = currentTrx();
    if (ticket.followupOfId) {
        await SupportTicketEvent.query()
            .where("tenant_id", tenant())
            .where("ticket_id", Number(ticket.followupOfId))
            .where("kind", "followup")
            .whereRaw("(payload->>'ticket_id')::bigint = ?", [Number(ticket.id)])
            .delete();
    }
    await ticket.delete();
    deleteObjectsAfterCommit(trx, keys);
    await recordAudit({
        ctx,
        action: "support.ticket.cancel",
        entityKind: "support_ticket",
        entityId: ticket.id,
        payload: { number: Number(ticket.number) },
        trx,
    });
}
