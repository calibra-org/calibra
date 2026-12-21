import type { HttpContext } from "@adonisjs/core/http";
import { foldSearchText } from "@raayti/links";

import { SupportRuleException } from "#exceptions/domain_exceptions";

/**
 * Raayti Support's pure rules (`docs/support.md` §4): the ticket vocabulary, the state machine, the
 * limits and the `E_TICKET_*` / `E_SUPPORT_*` refusals. No database, no clock of its own (callers
 * pass `now`), so every rule is unit-tested as a decision table (`tests/unit/support/ticket_rules.spec.ts`).
 */

/** Internal statuses. The shop sees five plain labels ({@link shopStatusOf}). */
export const TICKET_STATUSES = ["new", "open", "on_hold", "awaiting_customer", "solved", "closed"] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

/** Priorities, lowest first (the order {@link bumpPriority} climbs). */
export const TICKET_PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];

/** The member's answer to «how bad is it?» (§2 step 4). Each maps to one priority. */
export const TICKET_IMPACTS = ["shop_down", "feature_broken", "workaround", "question"] as const;
export type TicketImpact = (typeof TICKET_IMPACTS)[number];

/**
 * The only impact a member may send (owner, 2026-12-21: everyone would pick the fastest answer, so
 * priority is Raayti's call). `shop_down` is the one honest emergency path: «the shop is down and
 * customers cannot buy». Everything else is derived from the topic; operators change it in the console.
 */
export const MEMBER_IMPACTS = ["shop_down"] as const satisfies readonly TicketImpact[];

/** How far back {@link MEMBER_IMPACTS} use is counted when a shop flags another emergency. */
export const EMERGENCY_LOOKBACK_DAYS = 30;

/** Where a ticket was filed from. */
export const TICKET_CHANNELS = ["dashboard", "mcp", "console", "email"] as const;
export type TicketChannel = (typeof TICKET_CHANNELS)[number];

/** Who wrote a message or caused an event. */
export const SUPPORT_ACTOR_KINDS = ["member", "operator", "system"] as const;
export type SupportActorKind = (typeof SUPPORT_ACTOR_KINDS)[number];

/** Message visibility: `internal` notes never reach the shop's API. */
export const MESSAGE_VISIBILITIES = ["public", "internal"] as const;
export type MessageVisibility = (typeof MESSAGE_VISIBILITIES)[number];

/** A participant's relation to a ticket. */
export const PARTICIPANT_ROLES = ["requester", "cc"] as const;
export type ParticipantRole = (typeof PARTICIPANT_ROLES)[number];

/** Incident lifecycle. */
export const INCIDENT_STATUSES = ["investigating", "identified", "monitoring", "resolved"] as const;
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];

/** Feature-request tracker states. */
export const FEATURE_REQUEST_STATUSES = ["open", "planned", "in_progress", "shipped", "declined"] as const;
export type FeatureRequestStatus = (typeof FEATURE_REQUEST_STATUSES)[number];

/** CSAT faces: «عالی / معمولی / ناراضی» stored as 3 / 2 / 1. */
export const CSAT_SCORES = { great: 3, okay: 2, unhappy: 1 } as const;
export type CsatScore = (typeof CSAT_SCORES)[keyof typeof CSAT_SCORES];

/** What the shop reads for each internal status (§4 "Customer-facing status map"). */
export const SHOP_STATUSES = ["awaiting_support", "in_progress", "awaiting_you", "solved", "closed"] as const;
export type ShopStatus = (typeof SHOP_STATUSES)[number];

/** The ticket's timeline event kinds (`support_ticket_events.kind`). */
export const TICKET_EVENT_KINDS = [
    "created",
    "status",
    "priority",
    "category",
    "team",
    "assignee",
    "tags",
    "snooze",
    "spam",
    "escalated",
    "reopened",
    "merged",
    "merged_from",
    "followup",
    "incident_linked",
    "incident_unlinked",
    "feature_linked",
    "access_granted",
    "access_revoked",
    "shared",
    "cc",
    "sla_warned",
    "sla_breached",
    "csat",
    "reminder",
] as const;
export type TicketEventKind = (typeof TICKET_EVENT_KINDS)[number];

/** Limits (§2, §5). Every number the API enforces lives here. */
export const SUPPORT_LIMITS = {
    /** A derived or edited subject, in characters. */
    subjectMax: 80,
    /** The shortest description worth sending. */
    bodyMin: 10,
    /** A message body, in characters. */
    bodyMax: 10_000,
    /** Line breaks in one message. */
    bodyMaxNewlines: 400,
    /** Attachments per message (and per new ticket). */
    attachmentsPerMessage: 5,
    /** Bytes per attachment. */
    attachmentMaxBytes: 20 * 1024 * 1024,
    /** A pending (not yet sent) upload is pruned after this many hours. */
    pendingUploadTtlHours: 24,
    /** New tickets per member per day. */
    ticketsPerMemberPerDay: 10,
    /** New tickets per shop per day. */
    ticketsPerShopPerDay: 30,
    /** CC'd members on one ticket. */
    ccMax: 10,
    /** Tags on one ticket, and the longest tag. */
    tagsMax: 10,
    tagMaxLength: 32,
    /** Linked records on one ticket. */
    linkedRefsMax: 10,
    /** Answered topic fields on one ticket. */
    fieldsMax: 3,
    /** Bytes of the captured context JSON. */
    contextMaxBytes: 16 * 1024,
    /** Failed requests kept in the captured context. */
    contextFailedRequestsMax: 5,
    /** The undo window after sending, in seconds (operators are notified after it). */
    undoWindowSeconds: 5,
    /** Temporary panel access granted from a ticket, in hours. */
    accessGrantHours: 72,
    /** A solved ticket closes this many calendar days after it was solved. */
    closeAfterSolvedDays: 5,
    /** The «منتظر پاسخ شما» reminder goes out after this many business days. */
    reminderAfterBusinessDays: 3,
    /** A ticket still waiting on the shop is solved this many business days after the wait began. */
    autoSolveAfterBusinessDays: 7,
    /** A CSAT rating can be changed for this many days after it was first given. */
    csatChangeDays: 10,
    /** A public operator reply unread this long sends an SMS (urgent: at once). */
    smsUnreadAfterMinutes: 10,
    /** Share of a target after which the SLA sweep warns. */
    slaWarnRatio: 0.75,
} as const;

/** Attachment MIME types members and operators may upload (sniffed, never trusted from the client). */
export const ATTACHMENT_MIME_ALLOWLIST = [
    "image/png",
    "image/jpeg",
    "image/webp",
    "image/gif",
    "application/pdf",
    "text/plain",
    "text/csv",
    "application/json",
    "application/har+json",
] as const;
export type AttachmentMime = (typeof ATTACHMENT_MIME_ALLOWLIST)[number];

/** Impact → priority (§2 step 4). */
const IMPACT_PRIORITY: Record<TicketImpact, TicketPriority> = {
    shop_down: "urgent",
    feature_broken: "high",
    workaround: "normal",
    question: "low",
};

/** The priority a member's impact answer starts the ticket at. */
export function priorityForImpact(impact: TicketImpact): TicketPriority {
    return IMPACT_PRIORITY[impact];
}

/** One step up (escalation); `urgent` stays `urgent`. */
export function bumpPriority(priority: TicketPriority): TicketPriority {
    const index = TICKET_PRIORITIES.indexOf(priority);
    return TICKET_PRIORITIES[Math.min(index + 1, TICKET_PRIORITIES.length - 1)]!;
}

/** Orders priorities for sorting: urgent first. */
export function priorityRank(priority: TicketPriority): number {
    return TICKET_PRIORITIES.length - 1 - TICKET_PRIORITIES.indexOf(priority);
}

/** The label the shop sees for an internal status. Snooze never changes it (§4). */
export function shopStatusOf(status: TicketStatus): ShopStatus {
    switch (status) {
        case "new":
        case "open":
            return "awaiting_support";
        case "on_hold":
            return "in_progress";
        case "awaiting_customer":
            return "awaiting_you";
        case "solved":
            return "solved";
        case "closed":
            return "closed";
    }
}

/** Statuses in which it is the support team's turn to answer (the SLA clock runs). */
export function isOurTurn(status: TicketStatus): boolean {
    return status === "new" || status === "open" || status === "on_hold";
}

/** Not yet solved or closed. */
export function isOpenStatus(status: TicketStatus): boolean {
    return status !== "solved" && status !== "closed";
}

export function isTicketStatus(value: unknown): value is TicketStatus {
    return typeof value === "string" && (TICKET_STATUSES as readonly string[]).includes(value);
}

export function isTicketPriority(value: unknown): value is TicketPriority {
    return typeof value === "string" && (TICKET_PRIORITIES as readonly string[]).includes(value);
}

/** What a transition asks the SLA engine and the caller to do, besides changing the status. */
export interface TransitionEffects {
    /** Stamp `first_responded_at` (first public operator reply). */
    firstResponse: boolean;
    /** Entering `awaiting_customer`: start the pause (`sla_paused_since = now`). */
    pauseSla: boolean;
    /** Leaving `awaiting_customer`: add the paused business minutes and shift the resolution due. */
    resumeSla: boolean;
    /** A member wrote while it was our turn and no reply is pending: set `next_response_due_at`. */
    startNextResponse: boolean;
    /** Our reply ends the pending next-response target. */
    clearNextResponse: boolean;
    /** Solved: the targets are fulfilled (`solved_at = now`). */
    fulfil: boolean;
    /** Solved → open by a member's reply: `reopened_count++` and back to the last assignee. */
    reopen: boolean;
    /** Leaving `solved` for an open status (by anyone): the SLA targets run again. */
    reactivate: boolean;
    /** Close stamps `closed_at`. */
    close: boolean;
}

/** The ticket state a transition reads. */
export interface TicketState {
    status: TicketStatus;
    firstRespondedAt: Date | null;
    nextResponseDueAt: Date | null;
    solvedAt: Date | null;
}

/** Something that happens to a ticket. */
export type TicketEvent =
    /** A public operator reply, with the status picked on the send button (default «منتظر پاسخ شما»). */
    | { kind: "operator_reply"; thenStatus?: TicketStatus }
    /** An internal note, an assignment or any other first internal action: `new` → `open`. */
    | { kind: "operator_touch" }
    /** A member (requester or CC) replied. */
    | { kind: "member_reply" }
    /** An operator sets the status from the header select. */
    | { kind: "set_status"; to: TicketStatus }
    /** A member marked it solved («مشکلم حل شد»). */
    | { kind: "member_solve" }
    /** The lifecycle job solved a ticket left waiting on the shop. */
    | { kind: "auto_solve" }
    /** The lifecycle job closed a solved ticket. */
    | { kind: "auto_close" }
    /** Merged into another ticket of the same shop. */
    | { kind: "merge" }
    /** A resolved incident solves its linked tickets. */
    | { kind: "incident_resolved" };

export interface TransitionResult {
    from: TicketStatus;
    to: TicketStatus;
    changed: boolean;
    effects: TransitionEffects;
}

/** A refused transition, before it is turned into an HTTP error. */
export class TicketTransitionError extends Error {
    constructor(
        readonly code: "E_TICKET_CLOSED" | "E_TICKET_TRANSITION",
        readonly from: TicketStatus,
        readonly event: TicketEvent["kind"],
    ) {
        super(`${code}: ${event} from ${from}`);
    }
}

const NO_EFFECTS: TransitionEffects = {
    firstResponse: false,
    pauseSla: false,
    resumeSla: false,
    startNextResponse: false,
    clearNextResponse: false,
    fulfil: false,
    reopen: false,
    reactivate: false,
    close: false,
};

/** Statuses an operator can pick on a reply or in the header: never `new` (the past) or `closed` (system only). */
export const OPERATOR_SETTABLE_STATUSES: readonly TicketStatus[] = ["open", "on_hold", "awaiting_customer", "solved"];

/** The status a transition lands on, before effects. */
function target(state: TicketState, event: TicketEvent): TicketStatus {
    const from = state.status;
    switch (event.kind) {
        case "operator_reply": {
            const to = event.thenStatus ?? "awaiting_customer";
            if (!OPERATOR_SETTABLE_STATUSES.includes(to))
                throw new TicketTransitionError("E_TICKET_TRANSITION", from, event.kind);
            return to;
        }
        case "operator_touch":
            return from === "new" ? "open" : from;
        case "member_reply":
            return from === "new" ? "new" : "open";
        case "set_status":
            if (!OPERATOR_SETTABLE_STATUSES.includes(event.to))
                throw new TicketTransitionError("E_TICKET_TRANSITION", from, event.kind);
            return event.to;
        case "member_solve":
        case "incident_resolved":
            return "solved";
        case "auto_solve":
            if (from !== "awaiting_customer") throw new TicketTransitionError("E_TICKET_TRANSITION", from, event.kind);
            return "solved";
        case "auto_close":
            if (from !== "solved") throw new TicketTransitionError("E_TICKET_TRANSITION", from, event.kind);
            return "closed";
        case "merge":
            return "closed";
    }
}

/**
 * The state machine (§4 "Transitions"). Returns where the ticket goes and what else must happen;
 * throws {@link TicketTransitionError} for a refused move. `closed` is terminal for every event: a
 * member's reply there is `E_TICKET_CLOSED` (the UI offers a follow-up).
 */
export function transition(state: TicketState, event: TicketEvent): TransitionResult {
    const from = state.status;
    if (from === "closed") throw new TicketTransitionError("E_TICKET_CLOSED", from, event.kind);
    const to = target(state, event);
    const effects: TransitionEffects = { ...NO_EFFECTS };
    const publicOperatorReply = event.kind === "operator_reply";

    if (publicOperatorReply) {
        effects.firstResponse = state.firstRespondedAt === null;
        effects.clearNextResponse = state.nextResponseDueAt !== null;
    }
    if (event.kind === "member_reply") {
        effects.reopen = from === "solved";
        const answered = state.firstRespondedAt !== null;
        effects.startNextResponse =
            answered && (state.nextResponseDueAt === null || from === "solved" || from === "awaiting_customer");
    }
    if (to === "awaiting_customer" && from !== "awaiting_customer") effects.pauseSla = true;
    if (from === "awaiting_customer" && to !== "awaiting_customer") effects.resumeSla = true;
    if (to === "solved" && from !== "solved") effects.fulfil = true;
    if (to === "closed") effects.close = true;
    if (from === "solved" && to !== "solved" && to !== "closed") effects.reactivate = true;

    return { from, to, changed: from !== to, effects };
}

/** True once a solved ticket is due to close (5 calendar days after `solvedAt`). */
export function shouldAutoClose(solvedAt: Date, now: Date): boolean {
    return now.getTime() - solvedAt.getTime() >= SUPPORT_LIMITS.closeAfterSolvedDays * 86_400_000;
}

/** True while a CSAT rating given at `ratedAt` (or a ticket solved at `solvedAt`) can still be set or changed. */
export function csatChangeable(firstRatedOrSolvedAt: Date, now: Date): boolean {
    return now.getTime() - firstRatedOrSolvedAt.getTime() <= SUPPORT_LIMITS.csatChangeDays * 86_400_000;
}

const SENTENCE_END = /[.!?؟。\n]/;

/**
 * Strips the light-markdown markers the subject must not carry (bold stars, backticks, list
 * markers, quote markers, fences). The full renderer lives in `@raayti/shared/light-markdown` (source-only, so the
 * API cannot import it); this is the small text-only subset the API needs for subjects and search.
 */
export function plainTextOf(body: string): string {
    return (
        body
            .replace(/\r\n?/g, "\n")
            .replace(/^\s{0,3}```.*$/gm, "")
            .replace(/^\s{0,3}(?:>\s?)+/gm, "")
            .replace(/^[ \t]*(?:[-*•]|[0-9۰-۹٠-٩]{1,3}[.)])\s+/gm, "")
            .replace(/[\u200b\u200e\u200f]/g, "")
            .replace(/\*\*(\S(?:.*?\S)?)\*\*/g, "$1")
            .replace(/`([^`]+)`/g, "$1")
            // oxlint-disable-next-line no-control-regex -- removing stray control characters from message text is the point
            .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
            .replace(/[ \t]+/g, " ")
            .replace(/\n{3,}/g, "\n\n")
            .trim()
    );
}

/**
 * The subject a description implies (§2 step 13): its first sentence, trimmed to
 * {@link SUPPORT_LIMITS.subjectMax} characters at a word boundary with an ellipsis.
 */
export function deriveSubject(body: string): string {
    const text = plainTextOf(body);
    const first = (text.split(SENTENCE_END)[0] ?? "").replace(/\s+/g, " ").trim();
    const sentence = first.length > 0 ? first : text.replace(/\s+/g, " ").trim();
    const chars = [...sentence];
    if (chars.length <= SUPPORT_LIMITS.subjectMax) return sentence;
    const cut = chars.slice(0, SUPPORT_LIMITS.subjectMax - 1).join("");
    const space = cut.lastIndexOf(" ");
    return `${(space > SUPPORT_LIMITS.subjectMax / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/**
 * The folded text the ticket list searches (`support_tickets.search_text`): `#number`, the subject
 * and every public message, folded like the rest of the app's search (`@raayti/links`).
 */
export function buildSearchText(parts: { number: number | string; subject: string; bodies: string[] }): string {
    return foldSearchText([`#${parts.number}`, parts.subject, ...parts.bodies.map(plainTextOf)].join(" ")).slice(0, 100_000);
}

/** `#1234` / `۱۲۳۴` / `1234` as a ticket number, else `null` (the console's jump-to-ticket). */
export function parseTicketNumber(query: string): number | null {
    const folded = foldSearchText(query).replace(/^#/, "");
    if (!/^[0-9]{1,12}$/.test(folded)) return null;
    const value = Number(folded);
    return Number.isSafeInteger(value) && value > 0 ? value : null;
}

/** A body is acceptable when its plain text is long enough and it stays within the caps. */
export function bodyProblem(
    body: string,
    options: { min?: number } = {},
): "empty" | "too_short" | "too_long" | "too_many_lines" | null {
    const text = plainTextOf(body);
    if (text.length === 0) return "empty";
    if ([...text].length < (options.min ?? 1)) return "too_short";
    if ([...body].length > SUPPORT_LIMITS.bodyMax) return "too_long";
    if ((body.match(/\n/g)?.length ?? 0) > SUPPORT_LIMITS.bodyMaxNewlines) return "too_many_lines";
    return null;
}

/** Normalises tags: trimmed, folded lower case, deduplicated, capped. */
export function normalizeTags(tags: readonly string[]): string[] {
    const out: string[] = [];
    for (const raw of tags) {
        const tag = foldSearchText(raw).replace(/\s+/g, "-").slice(0, SUPPORT_LIMITS.tagMaxLength);
        if (tag.length > 0 && !out.includes(tag)) out.push(tag);
        if (out.length >= SUPPORT_LIMITS.tagsMax) break;
    }
    return out;
}

/** Fills `{{path|fallback}}` macro variables from `values`; an unknown or empty value uses its fallback (or nothing). */
export function renderMacro(template: string, values: Record<string, string | null | undefined>): string {
    return template.replace(/\{\{\s*([a-z_]+(?:\.[a-z_]+)*)\s*(?:\|([^}]*))?\}\}/g, (_match, key: string, fallback?: string) => {
        const value = values[key];
        return value !== undefined && value !== null && value.trim() !== "" ? value : (fallback ?? "").trim();
    });
}

/** The macro variables v1 knows (§3 "Saved replies"). */
export const MACRO_VARIABLES = [
    "member.first_name",
    "shop.name",
    "shop.domain",
    "shop.plan",
    "ticket.number",
    "agent.first_name",
] as const;

function message(ctx: HttpContext | null, key: string, fallback: string, data: Record<string, unknown> = {}): string {
    return ctx ? ctx.i18n.t(`messages.support.errors.${key}`, data, fallback) : fallback;
}

/** 404 `E_TICKET_NOT_FOUND`: no such ticket, or not one this caller may see. */
export function ticketNotFound(ctx: HttpContext | null): SupportRuleException {
    return new SupportRuleException("E_TICKET_NOT_FOUND", message(ctx, "not_found", "Ticket not found."), 404);
}

/** 409 `E_TICKET_CLOSED`: the ticket is closed; a reply starts a follow-up instead. */
export function ticketClosed(ctx: HttpContext | null, ticketId?: number): SupportRuleException {
    return new SupportRuleException(
        "E_TICKET_CLOSED",
        message(ctx, "closed", "This ticket is closed. Start a follow-up instead."),
        409,
        ticketId === undefined ? undefined : { ticket_id: ticketId },
    );
}

/** 422 `E_TICKET_TRANSITION`: the status change is not allowed from the current status. */
export function ticketTransitionRefused(ctx: HttpContext | null, from: TicketStatus, to?: TicketStatus): SupportRuleException {
    return new SupportRuleException(
        "E_TICKET_TRANSITION",
        message(ctx, "transition", "This status change isn't allowed."),
        422,
        to ? { from, to } : { from },
    );
}

/** Maps a {@link TicketTransitionError} to its HTTP refusal. */
export function transitionErrorToException(
    ctx: HttpContext | null,
    error: TicketTransitionError,
    ticketId?: number,
): SupportRuleException {
    return error.code === "E_TICKET_CLOSED" ? ticketClosed(ctx, ticketId) : ticketTransitionRefused(ctx, error.from);
}

/** 409 `E_TICKET_STALE`: a newer public message arrived since the sender last looked (send-time guard). */
export function ticketStale(
    ctx: HttpContext | null,
    latest: { id: number; authorName: string | null; createdAt: Date },
): SupportRuleException {
    return new SupportRuleException("E_TICKET_STALE", message(ctx, "stale", "Someone replied while you were writing."), 409, {
        latest_message_id: latest.id,
        latest_author_name: latest.authorName,
        latest_created_at: latest.createdAt.toISOString(),
    });
}

/** 409 `E_TICKET_VERSION`: the ticket changed since the field was read (field PATCH `version`). */
export function ticketVersionMismatch(ctx: HttpContext | null, current: number): SupportRuleException {
    return new SupportRuleException(
        "E_TICKET_VERSION",
        message(ctx, "version", "This ticket was changed by someone else."),
        409,
        {
            version: current,
        },
    );
}

/** 429 `E_TICKET_LIMIT`: the member's or the shop's daily new-ticket budget is spent. */
export function ticketLimit(ctx: HttpContext | null, scope: "member" | "shop", limit: number): SupportRuleException {
    return new SupportRuleException(
        "E_TICKET_LIMIT",
        message(ctx, `limit_${scope}`, "You've opened many tickets today. Add to an open ticket instead.", { limit }),
        429,
        { scope, limit },
    );
}

/** 422 `E_TICKET_BODY`: the description or reply is empty, too short or too long. */
export function ticketBodyInvalid(
    ctx: HttpContext | null,
    problem: NonNullable<ReturnType<typeof bodyProblem>>,
): SupportRuleException {
    return new SupportRuleException(
        "E_TICKET_BODY",
        message(ctx, `body_${problem}`, "Describe the problem a little more."),
        422,
        {
            problem,
            min: SUPPORT_LIMITS.bodyMin,
            max: SUPPORT_LIMITS.bodyMax,
        },
    );
}

/** 422 `E_TICKET_MERGE`: merge needs two different, open tickets of the same shop. */
export function ticketMergeInvalid(ctx: HttpContext | null, reason: "same" | "other_shop" | "closed"): SupportRuleException {
    return new SupportRuleException("E_TICKET_MERGE", message(ctx, `merge_${reason}`, "These tickets can't be merged."), 422, {
        reason,
    });
}

/** 409 `E_TICKET_CSAT`: the ticket isn't solved, or the rating window has passed. */
export function ticketCsatRefused(ctx: HttpContext | null, reason: "not_solved" | "window"): SupportRuleException {
    return new SupportRuleException("E_TICKET_CSAT", message(ctx, `csat_${reason}`, "This ticket can't be rated now."), 409, {
        reason,
        days: SUPPORT_LIMITS.csatChangeDays,
    });
}

/** 403 `E_SUPPORT_IMPERSONATED`: an operator signed in as a member never speaks as the member. */
export function supportImpersonated(ctx: HttpContext | null): SupportRuleException {
    return new SupportRuleException(
        "E_SUPPORT_IMPERSONATED",
        message(ctx, "impersonated", "Support tickets can't be written while signed in as a shop member."),
        403,
    );
}

/** 422 `E_SUPPORT_ATTACHMENT_TYPE`: the file's content is not an allowed type (SVG is always refused). */
export function attachmentTypeRefused(ctx: HttpContext | null, detected: string | null): SupportRuleException {
    return new SupportRuleException(
        "E_SUPPORT_ATTACHMENT_TYPE",
        message(ctx, "attachment_type", "This file type can't be attached."),
        422,
        { detected, allowed: [...ATTACHMENT_MIME_ALLOWLIST] },
    );
}

/** 413 `E_SUPPORT_ATTACHMENT_SIZE`: the file is over the per-file cap. */
export function attachmentTooLarge(ctx: HttpContext | null): SupportRuleException {
    return new SupportRuleException(
        "E_SUPPORT_ATTACHMENT_SIZE",
        message(ctx, "attachment_size", "This file is too large."),
        413,
        {
            max_bytes: SUPPORT_LIMITS.attachmentMaxBytes,
        },
    );
}

/** 422 `E_SUPPORT_ATTACHMENT_LIMIT`: more files than one message may carry, or an unknown / spent pending upload. */
export function attachmentLimit(ctx: HttpContext | null, reason: "count" | "unknown"): SupportRuleException {
    return new SupportRuleException(
        "E_SUPPORT_ATTACHMENT_LIMIT",
        message(ctx, `attachment_${reason}`, "These attachments can't be added."),
        422,
        { reason, max: SUPPORT_LIMITS.attachmentsPerMessage },
    );
}

/** 503 `E_SUPPORT_STORAGE_UNAVAILABLE`: the private attachment bucket is not configured. */
export function supportStorageUnavailable(ctx: HttpContext | null): SupportRuleException {
    return new SupportRuleException(
        "E_SUPPORT_STORAGE_UNAVAILABLE",
        message(ctx, "storage_unavailable", "Attachments are unavailable right now."),
        503,
    );
}
