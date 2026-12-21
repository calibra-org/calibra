import type { HttpContext } from "@adonisjs/core/http";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";

import { PlatformError } from "#exceptions/platform_error";
import SupportTicket from "#models/support_ticket";
import SupportTicketMessage from "#models/support_ticket_message";
import SupportTicketParticipant from "#models/support_ticket_participant";
import { recordAudit } from "#services/admin_audit_log_service";
import { ActorDirectory } from "#services/members/actor_directory";
import { PlatformAudit } from "#services/platform/platform_audit";
import { ACTIVE_DUE_SQL } from "#services/support/console_tickets";
import type { MacroActions } from "#services/support/defaults";
import { admin, withTicket } from "#services/support/operator_context";
import { applyTransition, loadSlaRuntime, recomputeDues } from "#services/support/sla_service";
import { claimablePending, attachToMessage } from "#services/support/ticket_attachments";
import { nudgeTicket } from "#services/support/ticket_live";
import { dispatchSupportNotify, type TicketMoment } from "#services/support/ticket_notifier";
import {
    bodyProblem,
    isTicketPriority,
    isTicketStatus,
    normalizeTags,
    OPERATOR_SETTABLE_STATUSES,
    plainTextOf,
    renderMacro,
    ticketBodyInvalid,
    ticketClosed,
    type TicketEvent,
    type TicketEventKind,
    ticketMergeInvalid,
    ticketNotFound,
    type TicketPriority,
    ticketStale,
    type TicketStatus,
    TicketTransitionError,
    ticketVersionMismatch,
    transition,
    transitionErrorToException,
    type TransitionResult,
} from "#services/support/ticket_rules";
import { refreshSearchText, writeEvent, latestPublicMessageId } from "#services/support/ticket_service";
import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * Raayti Support's console writes (`docs/support.md` §3): the header fields (with `version`), a public
 * reply or an internal note (send-with-status, mentions, the stale-send guard, macros), merge, bulk,
 * take-next and away. Each runs inside the ticket's shop context on `postgres_admin`
 * (`operator_context`), moves the status only through `transition()`, keeps the SLA columns in step,
 * appends events, audits on the platform log (and on the shop's when the shop can see the change),
 * nudges the shop's live channel and queues notifications after commit. A PATCH that changes nothing
 * writes nothing.
 */

const tenant = () => String(currentTenantId());
const at = (value: Date) => DateTime.fromJSDate(value).toUTC();

/** The acting operator. */
export interface Operator {
    id: number;
    name: string;
}

export function operatorOf(ctx: HttpContext): Operator {
    if (!ctx.platformUser) throw new PlatformError(401, "E_UNAUTHORIZED", "Unauthorized");
    return { id: Number(ctx.platformUser.id), name: ctx.platformUser.name };
}

/** Runs the state machine, mapping a refusal to its HTTP error. */
function move(ctx: HttpContext | null, ticket: SupportTicket, event: TicketEvent): TransitionResult {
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

/** 422 with a console code, localized from `messages.errors.platform.<CODE>`. */
function invalid(code: string, message: string, meta?: Record<string, unknown>): PlatformError {
    return new PlatformError(422, code, message, meta);
}

async function assertTeam(trx: TransactionClientContract, key: string): Promise<void> {
    const row = await trx.from("support_teams").where("key", key).where("active", true).select("key").first();
    if (!row) throw invalid("E_SUPPORT_TEAM", "Unknown team.", { team_key: key });
}

async function categoryOf(
    trx: TransactionClientContract,
    key: string,
): Promise<{ key: string; default_team: string | null } | null> {
    return (await trx.from("support_categories").where("key", key).select("key", "default_team").first()) as {
        key: string;
        default_team: string | null;
    } | null;
}

async function assertOperator(trx: TransactionClientContract, id: number): Promise<void> {
    const row = await trx.from("platform_users").where("id", id).whereNull("deleted_at").select("id").first();
    if (!row) throw invalid("E_SUPPORT_OPERATOR", "Unknown operator.", { platform_user_id: id });
}

/** Recounts a feature request's +1s: one per shop with a linked ticket. */
export async function recountVotes(trx: TransactionClientContract, featureRequestId: number): Promise<void> {
    await trx.rawQuery(
        `UPDATE support_feature_requests SET votes_count = (
            SELECT count(DISTINCT tenant_id) FROM support_tickets WHERE feature_request_id = ? AND NOT spam
         ), updated_at = now() WHERE id = ?`,
        [featureRequestId, featureRequestId],
    );
}

/** The header fields an operator may set (each `ConsoleSelect` sends one). */
export interface ConsolePatch {
    version?: number;
    status?: TicketStatus;
    priority?: TicketPriority;
    categoryKey?: string;
    teamKey?: string | null;
    assigneeId?: number | null;
    tags?: string[];
    snoozedUntil?: DateTime | null;
    spam?: boolean;
    incidentId?: number | null;
    featureRequestId?: number | null;
}

interface PatchOutcome {
    changed: boolean;
    from: Record<string, unknown>;
    to: Record<string, unknown>;
    /** Changes a shop member can see (status, priority, topic, incident). */
    shopVisible: boolean;
    moment: TicketMoment | null;
}

/**
 * Applies a patch to a locked ticket inside its shop context. `version` is checked only when
 * something would change (a same-value PATCH is a no-op whatever the version). Returns what moved.
 */
export async function applyPatch(
    ctx: HttpContext | null,
    ticket: SupportTicket,
    patch: ConsolePatch,
    operator: Operator,
    opts: { reason?: string } = {},
): Promise<PatchOutcome> {
    const trx = currentTrx();
    const ticketId = Number(ticket.id);
    const from: Record<string, unknown> = {};
    const to: Record<string, unknown> = {};
    const events: Array<{
        kind: TicketEventKind;
        from?: unknown;
        to?: unknown;
        internal: boolean;
        payload?: Record<string, unknown>;
    }> = [];
    let shopVisible = false;
    let moment: TicketMoment | null = null;
    const runtime = await loadSlaRuntime(trx, currentTenantId());
    const now = new Date();

    const wantsStatus = patch.status !== undefined && patch.status !== ticket.status;
    const wantsPriority = patch.priority !== undefined && patch.priority !== ticket.priority;
    const wantsCategory = patch.categoryKey !== undefined && patch.categoryKey !== ticket.categoryKey;
    const nextTags = patch.tags === undefined ? null : normalizeTags(patch.tags);
    const wantsTags = nextTags !== null && nextTags.join("\u0000") !== (ticket.tags ?? []).join("\u0000");
    const currentSnooze = ticket.snoozedUntil && ticket.snoozedUntil.toMillis() > Date.now() ? ticket.snoozedUntil : null;
    const wantsSnooze =
        patch.snoozedUntil !== undefined &&
        (patch.snoozedUntil === null ? currentSnooze !== null : currentSnooze?.toMillis() !== patch.snoozedUntil.toMillis());
    const nextAssignee = patch.assigneeId === undefined ? undefined : patch.assigneeId;
    const currentAssignee = ticket.assigneePlatformUserId === null ? null : Number(ticket.assigneePlatformUserId);
    const wantsAssignee = nextAssignee !== undefined && nextAssignee !== currentAssignee;
    const wantsSpam = patch.spam !== undefined && patch.spam !== ticket.spam;
    const currentIncident = ticket.incidentId === null ? null : Number(ticket.incidentId);
    const wantsIncident = patch.incidentId !== undefined && patch.incidentId !== currentIncident;
    const currentFeature = ticket.featureRequestId === null ? null : Number(ticket.featureRequestId);
    const wantsFeature = patch.featureRequestId !== undefined && patch.featureRequestId !== currentFeature;
    let wantsTeam = patch.teamKey !== undefined && patch.teamKey !== ticket.teamKey;

    const any =
        wantsStatus ||
        wantsPriority ||
        wantsCategory ||
        wantsTags ||
        wantsSnooze ||
        wantsAssignee ||
        wantsSpam ||
        wantsIncident ||
        wantsFeature ||
        wantsTeam;
    if (!any) return { changed: false, from, to, shopVisible, moment };
    if (patch.version !== undefined && patch.version !== ticket.version) throw ticketVersionMismatch(ctx, ticket.version);

    if (wantsCategory) {
        const category = await categoryOf(trx, patch.categoryKey!);
        if (!category) throw invalid("E_SUPPORT_CATEGORY", "Unknown topic.", { category_key: patch.categoryKey });
        from.category_key = ticket.categoryKey;
        to.category_key = category.key;
        events.push({ kind: "category", from: ticket.categoryKey, to: category.key, internal: false });
        ticket.categoryKey = category.key;
        shopVisible = true;
        if (patch.teamKey === undefined && category.default_team && category.default_team !== ticket.teamKey) {
            patch = { ...patch, teamKey: category.default_team };
            wantsTeam = true;
        }
    }
    if (wantsTeam) {
        if (patch.teamKey !== null) await assertTeam(trx, patch.teamKey!);
        from.team_key = ticket.teamKey;
        to.team_key = patch.teamKey;
        events.push({ kind: "team", from: ticket.teamKey, to: patch.teamKey, internal: true });
        ticket.teamKey = patch.teamKey ?? null;
    }
    if (wantsAssignee) {
        if (nextAssignee !== null) await assertOperator(trx, nextAssignee!);
        from.assignee_id = currentAssignee;
        to.assignee_id = nextAssignee;
        events.push({
            kind: "assignee",
            from: currentAssignee,
            to: nextAssignee,
            internal: true,
            payload: opts.reason ? { reason: opts.reason } : {},
        });
        if (currentAssignee !== null) ticket.lastAssigneePlatformUserId = currentAssignee;
        ticket.assigneePlatformUserId = nextAssignee ?? null;
        if (nextAssignee !== null) ticket.lastAssigneePlatformUserId = nextAssignee!;
    }
    if (wantsPriority) {
        from.priority = ticket.priority;
        to.priority = patch.priority;
        events.push({ kind: "priority", from: ticket.priority, to: patch.priority, internal: false });
        ticket.priority = patch.priority!;
        recomputeDues(ticket, runtime);
        shopVisible = true;
    }
    if (wantsTags) {
        from.tags = ticket.tags;
        to.tags = nextTags;
        events.push({ kind: "tags", from: ticket.tags, to: nextTags, internal: true });
        ticket.tags = nextTags!;
    }
    if (wantsSnooze) {
        const until = patch.snoozedUntil;
        if (until && until.toMillis() <= Date.now()) throw invalid("E_SUPPORT_SNOOZE", "Snooze must end in the future.");
        from.snoozed_until = currentSnooze?.toISO() ?? null;
        to.snoozed_until = until?.toUTC().toISO() ?? null;
        events.push({ kind: "snooze", from: from.snoozed_until, to: to.snoozed_until, internal: true });
        ticket.snoozedUntil = until ?? null;
    }
    if (wantsSpam) {
        from.spam = ticket.spam;
        to.spam = patch.spam;
        events.push({ kind: "spam", from: ticket.spam, to: patch.spam, internal: true });
        ticket.spam = patch.spam!;
    }
    if (wantsIncident) {
        let title: string | null = null;
        if (patch.incidentId !== null) {
            const incident = (await trx
                .from("support_incidents")
                .where("id", patch.incidentId!)
                .select("id", "title")
                .first()) as {
                title: string;
            } | null;
            if (!incident) throw invalid("E_SUPPORT_INCIDENT", "Unknown incident.", { incident_id: patch.incidentId });
            title = incident.title;
        }
        from.incident_id = currentIncident;
        to.incident_id = patch.incidentId;
        events.push({
            kind: patch.incidentId === null ? "incident_unlinked" : "incident_linked",
            from: currentIncident,
            to: patch.incidentId,
            internal: false,
            payload: title ? { title } : {},
        });
        ticket.incidentId = patch.incidentId ?? null;
        shopVisible = true;
    }
    if (wantsFeature) {
        if (patch.featureRequestId !== null) {
            const exists = await trx.from("support_feature_requests").where("id", patch.featureRequestId!).select("id").first();
            if (!exists)
                throw invalid("E_SUPPORT_FEATURE", "Unknown feature request.", { feature_request_id: patch.featureRequestId });
        }
        from.feature_request_id = currentFeature;
        to.feature_request_id = patch.featureRequestId;
        events.push({ kind: "feature_linked", from: currentFeature, to: patch.featureRequestId, internal: true });
        ticket.featureRequestId = patch.featureRequestId ?? null;
    }
    if (wantsStatus) {
        const result = move(ctx, ticket, { kind: "set_status", to: patch.status! });
        applyTransition(ticket, result, runtime, now);
        from.status = result.from;
        to.status = result.to;
        events.push({ kind: "status", from: result.from, to: result.to, internal: false, payload: { by: "operator" } });
        shopVisible = true;
        if (result.to === "awaiting_customer") moment = "awaiting_you";
        if (result.to === "solved") moment = "solved";
        if (result.to === "solved") ticket.csatOperatorId ??= ticket.assigneePlatformUserId ?? operator.id;
    } else if (ticket.status === "new") {
        const touched = move(ctx, ticket, { kind: "operator_touch" });
        if (touched.changed) {
            applyTransition(ticket, touched, runtime, now);
            events.push({ kind: "status", from: touched.from, to: touched.to, internal: false, payload: { by: "operator" } });
        }
    }

    ticket.version += 1;
    await ticket.save();
    for (const event of events) {
        await writeEvent(ticketId, event.kind, {
            from: event.from,
            to: event.to,
            actorKind: "operator",
            actorId: operator.id,
            payload: event.payload,
            internal: event.internal,
        });
    }
    if (wantsFeature) {
        if (currentFeature !== null) await recountVotes(trx, currentFeature);
        if (patch.featureRequestId) await recountVotes(trx, patch.featureRequestId);
    }
    await auditTicket(ctx, ticket, "support.ticket.update", { from, to }, shopVisible);
    if (shopVisible) nudgeTicket(ticketId);
    if (moment && !ticket.spam) {
        dispatchSupportNotify({ kind: "members", tenantId: Number(currentTenantId()), ticketId, moment });
    }
    return { changed: true, from, to, shopVisible, moment };
}

/** One platform audit row, plus the shop's own audit row when the shop can see the change. */
async function auditTicket(
    ctx: HttpContext | null,
    ticket: SupportTicket,
    action: string,
    payload: Record<string, unknown>,
    shopVisible: boolean,
): Promise<void> {
    const trx = currentTrx();
    const tenantId = Number(currentTenantId());
    await PlatformAudit.record(
        ctx,
        {
            action,
            entityKind: "support_ticket",
            entityId: Number(ticket.id),
            tenantId,
            payload: { number: Number(ticket.number), ...payload },
        },
        trx,
    );
    if (shopVisible) {
        await recordAudit({
            ctx: ctx ?? undefined,
            actorUserId: null,
            action,
            entityKind: "support_ticket",
            entityId: Number(ticket.id),
            payload: {
                number: Number(ticket.number),
                operator_id: ctx?.platformUser ? Number(ctx.platformUser.id) : null,
                ...payload,
            },
            trx,
            tenantId,
        });
    }
}

/** What a reply or note carries. */
export interface ConsoleReplyInput {
    body: string;
    visibility: "public" | "internal";
    lastSeenMessageId?: number | null;
    thenStatus?: TicketStatus | null;
    mentions?: number[];
    attachmentIds?: number[];
    macroId?: number | null;
}

/** A macro the operator may use: shared, or their own. */
export async function loadMacro(
    client: TransactionClientContract | ReturnType<typeof admin>,
    macroId: number,
    operatorId: number,
): Promise<{ id: number; body: string; actions: MacroActions } | null> {
    const row = (await client
        .from("support_macros")
        .where("id", macroId)
        .where("active", true)
        .where((scope) => scope.whereNull("owner_platform_user_id").orWhere("owner_platform_user_id", operatorId))
        .select("id", "body", "actions")
        .first()) as { id: number | string; body: string; actions: unknown } | null;
    if (!row) return null;
    return { id: Number(row.id), body: row.body, actions: macroActions(row.actions) };
}

/** A macro's stored actions, cleaned (unknown values dropped). */
export function macroActions(raw: unknown): MacroActions {
    const source = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const out: MacroActions = {};
    if (isTicketStatus(source.status) && OPERATOR_SETTABLE_STATUSES.includes(source.status)) out.status = source.status;
    if (isTicketPriority(source.priority)) out.priority = source.priority;
    if (Array.isArray(source.tags)) out.tags = normalizeTags(source.tags.filter((t): t is string => typeof t === "string"));
    if (typeof source.team === "string" && source.team.length > 0) out.team = source.team;
    return out;
}

/** The values a macro's `{{variables}}` read for this ticket and operator (`docs/support.md` §3). */
export async function macroValues(ticket: SupportTicket, operator: Operator): Promise<Record<string, string | null>> {
    const trx = currentTrx();
    const tenantId = Number(currentTenantId());
    const shop = (await trx
        .from("tenants as t")
        .leftJoin("plans as p", "p.id", "t.plan_id")
        .where("t.id", tenantId)
        .select("t.name", "t.slug", "p.name as plan")
        .first()) as { name: string; slug: string; plan: string | null } | null;
    const domain = (await trx
        .from("tenant_domains")
        .where("tenant_id", tenantId)
        .orderBy([
            { column: "is_primary", order: "desc" },
            { column: "id", order: "asc" },
        ])
        .select("domain")
        .first()) as { domain: string } | null;
    let memberFirst: string | null = null;
    if (ticket.requesterUserId !== null) {
        const labels = await ActorDirectory.labels(tenantId, [Number(ticket.requesterUserId)], trx);
        const name = labels.get(Number(ticket.requesterUserId))?.name ?? null;
        memberFirst = name?.trim().split(/\s+/)[0] ?? null;
    }
    return {
        "member.first_name": memberFirst,
        "shop.name": shop?.name ?? null,
        "shop.domain": domain?.domain ?? null,
        "shop.plan": shop?.plan ?? null,
        "ticket.number": String(ticket.number),
        "agent.first_name": operator.name.trim().split(/\s+/)[0] ?? null,
    };
}

/** Renders a macro's body for a ticket (the composer's preview and the bulk apply). */
export async function renderMacroFor(ticket: SupportTicket, operator: Operator, body: string): Promise<string> {
    return renderMacro(body, await macroValues(ticket, operator));
}

/** 422 `E_SUPPORT_MENTION`: a mention that is not a live operator. */
async function validMentions(trx: TransactionClientContract, ids: readonly number[]): Promise<number[]> {
    const unique = [...new Set(ids)].slice(0, 20);
    if (unique.length === 0) return [];
    const rows = (await trx.from("platform_users").whereIn("id", unique).whereNull("deleted_at").select("id")) as Array<{
        id: number | string;
    }>;
    const found = new Set(rows.map((row) => Number(row.id)));
    const missing = unique.find((id) => !found.has(id));
    if (missing !== undefined)
        throw invalid("E_SUPPORT_MENTION", "Only operators can be mentioned.", { platform_user_id: missing });
    return unique;
}

/**
 * A public reply (send-with-status: «ارسال و منتظر پاسخ شما» by default, «… و حل‌شده», «… و در حال
 * بررسی») or an internal note with `@mentions`. The stale guard: a public send carrying
 * `last_seen_message_id` older than the newest public message answers 409 `E_TICKET_STALE` with who
 * wrote it; resending with the newer id is "send anyway". A reply on an unassigned ticket assigns it
 * to the sender. A macro's actions apply with the send (its status unless one was picked).
 */
export async function replyAsOperator(
    ctx: HttpContext,
    ticket: SupportTicket,
    input: ConsoleReplyInput,
): Promise<SupportTicketMessage> {
    const operator = operatorOf(ctx);
    const trx = currentTrx();
    const ticketId = Number(ticket.id);
    const isPublic = input.visibility === "public";
    const problem = bodyProblem(input.body, { min: 1 });
    if (problem) throw ticketBodyInvalid(ctx, problem);
    if (isPublic && ticket.status === "closed") throw ticketClosed(ctx, ticketId);

    if (isPublic && input.lastSeenMessageId !== undefined && input.lastSeenMessageId !== null) {
        const latest = await latestPublicMessageId(ticketId);
        if (latest > input.lastSeenMessageId) {
            const row = await SupportTicketMessage.query().where("tenant_id", tenant()).where("id", latest).firstOrFail();
            let authorName: string | null = null;
            if (row.authorPlatformUserId !== null) {
                const op = (await trx
                    .from("platform_users")
                    .where("id", Number(row.authorPlatformUserId))
                    .select("name")
                    .first()) as {
                    name: string;
                } | null;
                authorName = op?.name ?? null;
            } else if (row.authorUserId !== null) {
                const labels = await ActorDirectory.labels(currentTenantId(), [Number(row.authorUserId)], trx);
                authorName = labels.get(Number(row.authorUserId))?.name ?? labels.get(Number(row.authorUserId))?.label ?? null;
            }
            throw ticketStale(ctx, { id: latest, authorName, createdAt: row.createdAt.toJSDate() });
        }
    }

    const macro = input.macroId ? await loadMacro(trx, input.macroId, operator.id) : null;
    if (input.macroId && !macro) throw invalid("E_SUPPORT_MACRO", "Unknown macro.", { macro_id: input.macroId });
    const mentions = isPublic ? [] : await validMentions(trx, input.mentions ?? []);
    const pending = await claimablePending(ctx, input.attachmentIds ?? [], { kind: "operator", id: operator.id });
    const runtime = await loadSlaRuntime(trx, currentTenantId());
    const now = new Date();

    const message = await SupportTicketMessage.create({
        ticketId,
        authorKind: "operator",
        authorUserId: null,
        authorPlatformUserId: operator.id,
        visibility: input.visibility,
        body: input.body,
        bodyText: plainTextOf(input.body),
        source: "console",
        mentions,
        viaMacroId: macro?.id ?? null,
    });
    await attachToMessage(ctx, trx, pending, ticketId, Number(message.id));

    const thenStatus = input.thenStatus ?? macro?.actions.status ?? null;
    const before = ticket.status;
    let result: TransitionResult;
    if (isPublic) {
        result = move(ctx, ticket, { kind: "operator_reply", thenStatus: thenStatus ?? undefined });
    } else {
        result = move(ctx, ticket, { kind: "operator_touch" });
    }
    applyTransition(ticket, result, runtime, now);
    if (isPublic && before === "awaiting_customer" && result.to === "awaiting_customer") {
        /** A new question restarts the wait: the reminder and auto-solve count from the latest one. */
        ticket.awaitingSince = at(now);
        ticket.remindedAt = null;
    }
    if (isPublic) {
        ticket.lastMessageAt = at(now);
        ticket.lastOperatorMessageAt = at(now);
        ticket.slaWarnedAt = null;
        if (result.to === "solved") ticket.csatOperatorId ??= ticket.assigneePlatformUserId ?? operator.id;
        await refreshSearchText(ticket);
    }
    const assignedNow = isPublic && ticket.assigneePlatformUserId === null;
    if (assignedNow) {
        ticket.assigneePlatformUserId = operator.id;
        ticket.lastAssigneePlatformUserId = operator.id;
    }
    const moment = isPublic ? replyMoment(result) : null;
    /** A moment that texts at once already covers this reply: the unread-SMS wait must not text again. */
    if (moment !== null && moment !== "replied") ticket.unreadSmsMessageId = Number(message.id);
    ticket.version += 1;
    await ticket.save();

    if (result.changed) {
        await writeEvent(ticketId, "status", {
            from: before,
            to: result.to,
            actorKind: "operator",
            actorId: operator.id,
            payload: { by: "operator" },
        });
    }
    if (assignedNow) {
        await writeEvent(ticketId, "assignee", {
            from: null,
            to: operator.id,
            actorKind: "operator",
            actorId: operator.id,
            internal: true,
        });
    }
    if (macro) {
        await trx.from("support_macros").where("id", macro.id).increment("usage_count", 1);
        const { status: _status, ...rest } = macro.actions;
        await applyMacroActions(ctx, ticket, rest, operator);
    }
    await auditTicket(
        ctx,
        ticket,
        isPublic ? "support.ticket.reply" : "support.ticket.note",
        {
            message_id: Number(message.id),
            attachments: pending.length,
            status: result.to,
            mentions: mentions.length,
            macro_id: macro?.id ?? null,
        },
        isPublic,
    );
    if (isPublic) {
        nudgeTicket(ticketId);
        if (!ticket.spam && moment !== null) {
            dispatchSupportNotify({
                kind: "members",
                tenantId: Number(currentTenantId()),
                ticketId,
                moment,
                messageId: Number(message.id),
            });
        }
    }
    return message;
}

/**
 * What the shop hears about a public reply (§7.3): solved when it solved the ticket, «منتظر پاسخ شما»
 * (texted at once) when it moved the ticket to waiting on the shop, else a plain reply (texted only
 * after 10 unread minutes). A further reply while already waiting is a plain reply, so the shop is
 * not texted on every message.
 */
export function replyMoment(result: Pick<TransitionResult, "to" | "changed">): TicketMoment {
    if (result.changed && result.to === "solved") return "solved";
    if (result.changed && result.to === "awaiting_customer") return "awaiting_you";
    return "replied";
}

/** A macro's non-status actions (priority, tags added, team) as one patch. */
export async function applyMacroActions(
    ctx: HttpContext | null,
    ticket: SupportTicket,
    actions: MacroActions,
    operator: Operator,
): Promise<void> {
    const patch: ConsolePatch = {};
    if (actions.priority) patch.priority = actions.priority;
    if (actions.team) patch.teamKey = actions.team;
    if (actions.tags?.length) patch.tags = [...(ticket.tags ?? []), ...actions.tags];
    if (actions.status) patch.status = actions.status;
    if (Object.keys(patch).length > 0) await applyPatch(ctx, ticket, patch, operator, { reason: "macro" });
}

/**
 * Merges `source` into the ticket `targetId` of the same shop (`docs/support.md` §3 "Merge"): the
 * source closes with `merged_into_id` (its SLA freezes, its messages show inline in the target), its
 * members join the target as CC, both timelines get an event, and one public system message in the
 * target tells the shop.
 */
export async function mergeTickets(ctx: HttpContext, sourceId: number, targetId: number): Promise<SupportTicket> {
    const operator = operatorOf(ctx);
    if (sourceId === targetId) throw ticketMergeInvalid(ctx, "same");
    return withTicket(
        ctx,
        sourceId,
        async (source) => {
            const trx = currentTrx();
            const target = await SupportTicket.query().where("tenant_id", tenant()).where("id", targetId).forUpdate().first();
            if (!target) {
                const elsewhere = await admin().from("support_tickets").where("id", targetId).select("id").first();
                throw elsewhere ? ticketMergeInvalid(ctx, "other_shop") : ticketNotFound(ctx);
            }
            if (source.status === "closed" || target.status === "closed") throw ticketMergeInvalid(ctx, "closed");
            const runtime = await loadSlaRuntime(trx, currentTenantId());
            const now = new Date();
            const result = move(ctx, source, { kind: "merge" });
            applyTransition(source, result, runtime, now);
            source.mergedIntoId = Number(target.id);
            source.version += 1;
            await source.save();

            const existing = await SupportTicketParticipant.query()
                .where("tenant_id", tenant())
                .where("ticket_id", Number(target.id));
            const known = new Set(existing.map((row) => Number(row.userId)));
            const incoming = await SupportTicketParticipant.query()
                .where("tenant_id", tenant())
                .where("ticket_id", Number(source.id));
            for (const row of incoming) {
                if (known.has(Number(row.userId))) continue;
                await SupportTicketParticipant.create({ ticketId: Number(target.id), userId: Number(row.userId), role: "cc" });
                known.add(Number(row.userId));
            }

            await writeEvent(Number(source.id), "merged", {
                from: result.from,
                to: "closed",
                actorKind: "operator",
                actorId: operator.id,
                payload: { ticket_id: Number(target.id), number: Number(target.number) },
            });
            await writeEvent(Number(target.id), "merged_from", {
                actorKind: "operator",
                actorId: operator.id,
                payload: { ticket_id: Number(source.id), number: Number(source.number) },
            });
            const text = `تیکت #${source.number} با این تیکت ادغام شد و گفتگو از این پس همین‌جا ادامه دارد.`;
            const notice = await SupportTicketMessage.create({
                ticketId: Number(target.id),
                authorKind: "system",
                authorUserId: null,
                authorPlatformUserId: null,
                visibility: "public",
                body: text,
                bodyText: text,
                source: "system",
                mentions: [],
            });
            target.lastMessageAt = at(now);
            target.version += 1;
            await target.save();
            await auditTicket(ctx, source, "support.ticket.merge", { into: Number(target.number) }, true);
            nudgeTicket(Number(source.id));
            nudgeTicket(Number(target.id));
            if (!target.spam) {
                dispatchSupportNotify({
                    kind: "members",
                    tenantId: Number(currentTenantId()),
                    ticketId: Number(target.id),
                    moment: "replied",
                    messageId: Number(notice.id),
                });
            }
            return target;
        },
        { lock: true },
    );
}

/**
 * «بعدی»: assigns the caller the most urgent unassigned open ticket of their teams (any team when
 * they belong to none), skipping rows another operator is taking at the same moment. `null` when the
 * queue is empty.
 */
export async function takeNext(ctx: HttpContext): Promise<SupportTicket | null> {
    const operator = operatorOf(ctx);
    const teams = (
        (await admin()
            .from("support_team_members as m")
            .join("support_teams as t", "t.id", "m.team_id")
            .where("m.platform_user_id", operator.id)
            .where("t.active", true)
            .select("t.key")) as Array<{ key: string }>
    ).map((row) => row.key);
    const skipped: number[] = [];
    for (let attempt = 0; attempt < 5; attempt += 1) {
        const query = admin()
            .from("support_tickets")
            .whereNull("assignee_platform_user_id")
            .whereNotIn("status", ["solved", "closed"])
            .where("spam", false)
            .where((scope) => scope.whereNull("snoozed_until").orWhere("snoozed_until", "<=", new Date()))
            .orderByRaw(`${ACTIVE_DUE_SQL} ASC NULLS LAST`)
            .orderByRaw("CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END")
            .orderBy("created_at", "asc")
            .select("id");
        if (teams.length > 0) query.whereIn("team_key", teams);
        if (skipped.length > 0) query.whereNotIn("id", skipped);
        const candidate = (await query.first()) as { id: number | string } | null;
        if (!candidate) return null;
        const id = Number(candidate.id);
        const taken = await withTicket(
            ctx,
            id,
            async (ticket) => {
                if (ticket.assigneePlatformUserId !== null) return null;
                await applyPatch(ctx, ticket, { assigneeId: operator.id }, operator, { reason: "take_next" });
                return ticket;
            },
            { lock: true },
        );
        if (taken) return taken;
        skipped.push(id);
    }
    return null;
}

/**
 * The «غایب» flag. Going away returns the operator's open tickets to their team queues (unassigned,
 * `last_assignee` kept so a reopen still finds them); coming back changes nothing else.
 */
export async function setAway(ctx: HttpContext, away: boolean): Promise<{ away: boolean; released: number }> {
    const operator = operatorOf(ctx);
    const current = (await admin()
        .from("platform_operator_availability")
        .where("platform_user_id", operator.id)
        .select("away")
        .first()) as { away: boolean } | null;
    await admin().rawQuery(
        `INSERT INTO platform_operator_availability (platform_user_id, away, away_since, updated_at)
         VALUES (?, ?, CASE WHEN ? THEN now() ELSE NULL END, now())
         ON CONFLICT (platform_user_id) DO UPDATE SET away = EXCLUDED.away,
             away_since = CASE WHEN EXCLUDED.away THEN COALESCE(platform_operator_availability.away_since, now()) ELSE NULL END,
             updated_at = now()`,
        [operator.id, away, away],
    );
    if ((current?.away ?? false) === away) return { away, released: 0 };
    await PlatformAudit.record(ctx, {
        action: "support.operator.away",
        entityKind: "platform_user",
        entityId: operator.id,
        payload: { away },
    });
    if (!away) return { away, released: 0 };
    /** Solved tickets are released too: a shop reply would reopen them onto an absent operator. */
    const rows = (await admin()
        .from("support_tickets")
        .where("assignee_platform_user_id", operator.id)
        .whereNot("status", "closed")
        .select("id", "tenant_id")) as Array<{ id: number | string; tenant_id: number | string }>;
    let released = 0;
    for (const row of rows) {
        await withTicket(
            ctx,
            Number(row.id),
            async (ticket) => {
                if (Number(ticket.assigneePlatformUserId) !== operator.id) return;
                const outcome = await applyPatch(ctx, ticket, { assigneeId: null }, operator, { reason: "away" });
                if (outcome.changed) released += 1;
            },
            { lock: true },
        );
    }
    return { away, released };
}

/** Marks the operator's mentions read and the inbox seen (the badge). */
export async function markSeen(operatorId: number, what: { mentions?: boolean; tickets?: boolean }): Promise<void> {
    await admin().rawQuery(
        `INSERT INTO platform_operator_availability (platform_user_id, away, mentions_read_at, tickets_seen_at, updated_at)
         VALUES (?, false, CASE WHEN ? THEN now() END, CASE WHEN ? THEN now() END, now())
         ON CONFLICT (platform_user_id) DO UPDATE SET
             mentions_read_at = CASE WHEN ? THEN now() ELSE platform_operator_availability.mentions_read_at END,
             tickets_seen_at = CASE WHEN ? THEN now() ELSE platform_operator_availability.tickets_seen_at END,
             updated_at = now()`,
        [operatorId, !!what.mentions, !!what.tickets, !!what.mentions, !!what.tickets],
    );
}

/** One bulk action (§3 "Bulk actions"). */
export type BulkAction =
    | { kind: "assign"; assigneeId: number | null }
    | { kind: "status"; status: TicketStatus }
    | { kind: "priority"; priority: TicketPriority }
    | { kind: "team"; teamKey: string }
    | { kind: "tags"; add: string[]; remove: string[] }
    | { kind: "incident"; incidentId: number | null }
    | { kind: "macro"; macroId: number };

/**
 * Applies one action to many tickets, each in its own transaction (one refusal never undoes the
 * others). Returns the tickets that changed, stayed the same, or were refused with their code.
 */
export async function bulkApply(
    ctx: HttpContext,
    ids: number[],
    action: BulkAction,
): Promise<{ changed: number[]; unchanged: number[]; failed: Array<{ id: number; code: string }> }> {
    const operator = operatorOf(ctx);
    const out = { changed: [] as number[], unchanged: [] as number[], failed: [] as Array<{ id: number; code: string }> };
    if (action.kind === "macro") {
        const macro = await loadMacro(admin(), action.macroId, operator.id);
        if (!macro) throw invalid("E_SUPPORT_MACRO", "Unknown macro.", { macro_id: action.macroId });
    }
    for (const id of new Set(ids)) {
        try {
            const changed = await withTicket(
                ctx,
                id,
                async (ticket) => {
                    switch (action.kind) {
                        case "assign":
                            return (await applyPatch(ctx, ticket, { assigneeId: action.assigneeId }, operator)).changed;
                        case "status":
                            return (await applyPatch(ctx, ticket, { status: action.status }, operator)).changed;
                        case "priority":
                            return (await applyPatch(ctx, ticket, { priority: action.priority }, operator)).changed;
                        case "team":
                            return (await applyPatch(ctx, ticket, { teamKey: action.teamKey }, operator)).changed;
                        case "incident":
                            return (await applyPatch(ctx, ticket, { incidentId: action.incidentId }, operator)).changed;
                        case "tags": {
                            const remove = new Set(normalizeTags(action.remove));
                            const next = [...(ticket.tags ?? []).filter((tag) => !remove.has(tag)), ...action.add];
                            return (await applyPatch(ctx, ticket, { tags: next }, operator)).changed;
                        }
                        case "macro": {
                            const macro = (await loadMacro(currentTrx(), action.macroId, operator.id))!;
                            const body = await renderMacroFor(ticket, operator, macro.body);
                            await replyAsOperator(ctx, ticket, { body, visibility: "public", macroId: macro.id });
                            return true;
                        }
                    }
                },
                { lock: true },
            );
            (changed ? out.changed : out.unchanged).push(id);
        } catch (error) {
            const code = (error as { code?: string }).code ?? "E_UNKNOWN";
            out.failed.push({ id, code });
        }
    }
    return out;
}
