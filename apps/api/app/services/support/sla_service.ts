import type { QueryClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";

import type SupportTicket from "#models/support_ticket";
import { holidayIndex } from "#services/support/sla_calendar";
import {
    addClockMinutes,
    computeDues,
    nextResponseDue,
    clockMinutesBetween,
    resolvePolicy,
    type SlaContext,
    type SlaPolicy,
} from "#services/support/sla_policy";
import { loadPolicies, loadSlaContext, planTierOf } from "#services/support/support_catalog";
import type { TicketPriority, TransitionResult } from "#services/support/ticket_rules";

/**
 * The SLA engine's stateful half (`docs/support.md` §4 "SLA engine"): loads one shop's calendar,
 * holidays and policy row, stamps due times on a new ticket, and applies a transition's effects to a
 * ticket row. The maths lives in the pure `sla_policy` / `sla_calendar`; this only reads and writes
 * columns. Shared by the shop API, the console and the jobs.
 */

/** Everything a due computation needs for one shop. */
export interface SlaRuntime {
    ctx: SlaContext;
    policies: SlaPolicy[];
    planTier: string | null;
}

/** Loads the calendar, holidays, matrix and the shop's plan tier on `client`. */
export async function loadSlaRuntime(client: QueryClientContract, tenantId: bigint | number | string): Promise<SlaRuntime> {
    const context = await loadSlaContext(client);
    const policies = await loadPolicies(client);
    const planTier = await planTierOf(client, tenantId);
    return { ctx: { calendar: context.calendar, holidays: holidayIndex(context.holidays) }, policies, planTier };
}

/** The policy row for a priority on this shop's plan, or `null` (no SLA). */
export function policyFor(runtime: SlaRuntime, priority: TicketPriority): SlaPolicy | null {
    return resolvePolicy(runtime.policies, runtime.planTier, priority);
}

const toJs = (value: DateTime | null | undefined): Date | null => (value ? value.toJSDate() : null);
const toLuxon = (value: Date): DateTime => DateTime.fromJSDate(value).toUTC();

/** The first reply the shop can expect for a ticket opened at `at` with `priority`. */
export function expectedFirstReplyAt(runtime: SlaRuntime, priority: TicketPriority, at: Date): Date | null {
    const policy = policyFor(runtime, priority);
    if (!policy) return null;
    return addClockMinutes(at, policy.firstResponseMin, policy.clock, runtime.ctx);
}

/** Stamps policy and due times on a new ticket created at `now`. */
export function stampNewTicketDues(ticket: SupportTicket, runtime: SlaRuntime, now: Date): void {
    const policy = policyFor(runtime, ticket.priority);
    ticket.slaPolicyId = policy?.id ?? null;
    if (!policy) {
        ticket.firstResponseDueAt = null;
        ticket.resolutionDueAt = null;
        return;
    }
    const dues = computeDues({ createdAt: now, policy, pausedMinutes: 0 }, runtime.ctx);
    ticket.firstResponseDueAt = toLuxon(dues.firstResponseDueAt);
    ticket.resolutionDueAt = toLuxon(dues.resolutionDueAt);
}

/**
 * The minutes a ticket has spent paused, on `policy`'s clock: wall minutes for a calendar (urgent)
 * policy, business minutes otherwise. Both counters are kept, so a priority change between the two
 * clocks re-plans with the right one.
 */
export function pausedOnClock(
    ticket: Pick<SupportTicket, "slaPausedMinutes" | "slaPausedCalendarMinutes">,
    policy: Pick<SlaPolicy, "clock"> | null,
): number {
    return policy?.clock === "calendar" ? ticket.slaPausedCalendarMinutes : ticket.slaPausedMinutes;
}

/** Adds the pause from `since` to `now` to both counters. */
function addPause(ticket: SupportTicket, since: Date, now: Date, ctx: SlaContext): void {
    ticket.slaPausedMinutes += clockMinutesBetween(since, now, "business", ctx);
    ticket.slaPausedCalendarMinutes += clockMinutesBetween(since, now, "calendar", ctx);
}

/**
 * Re-runs the dues after a priority (or policy) change, from the ticket's ORIGINAL creation and the
 * minutes it has spent paused. A breach already stamped stays stamped (§4: never backdate one); a
 * pending next-response target restarts from the last member message on the new policy.
 */
export function recomputeDues(ticket: SupportTicket, runtime: SlaRuntime): void {
    const policy = policyFor(runtime, ticket.priority);
    ticket.slaPolicyId = policy?.id ?? null;
    if (!policy) return;
    const createdAt = toJs(ticket.createdAt) ?? new Date();
    const dues = computeDues({ createdAt, policy, pausedMinutes: pausedOnClock(ticket, policy) }, runtime.ctx);
    if (!ticket.firstRespondedAt) ticket.firstResponseDueAt = toLuxon(dues.firstResponseDueAt);
    ticket.resolutionDueAt = toLuxon(dues.resolutionDueAt);
    if (ticket.nextResponseDueAt && ticket.lastCustomerMessageAt) {
        ticket.nextResponseDueAt = toLuxon(nextResponseDue(ticket.lastCustomerMessageAt.toJSDate(), policy, runtime.ctx));
    }
    ticket.slaWarnedAt = null;
}

/**
 * Applies a transition and its effects to the row (status, SLA pause and resume, next response,
 * solve, reopen, close). The caller saves the row and writes the events. `now` is the moment of the
 * change.
 */
export function applyTransition(ticket: SupportTicket, result: TransitionResult, runtime: SlaRuntime, now: Date): void {
    const { effects } = result;
    const policy = policyFor(runtime, ticket.priority);
    const at = toLuxon(now);

    if (effects.resumeSla && ticket.slaPausedSince) {
        addPause(ticket, ticket.slaPausedSince.toJSDate(), now, runtime.ctx);
        ticket.slaPausedSince = null;
        ticket.awaitingSince = null;
        ticket.remindedAt = null;
    }
    if (effects.reactivate && ticket.solvedAt) {
        /** Time spent solved does not count against the resolution target. */
        addPause(ticket, ticket.solvedAt.toJSDate(), now, runtime.ctx);
        ticket.solvedAt = null;
    }
    if ((effects.resumeSla || effects.reactivate) && policy) {
        const createdAt = toJs(ticket.createdAt) ?? now;
        ticket.resolutionDueAt = toLuxon(
            computeDues({ createdAt, policy, pausedMinutes: pausedOnClock(ticket, policy) }, runtime.ctx).resolutionDueAt,
        );
    }
    if (effects.pauseSla) {
        ticket.slaPausedSince = at;
        ticket.awaitingSince = at;
        ticket.remindedAt = null;
    }
    if (effects.firstResponse) ticket.firstRespondedAt = at;
    if (effects.clearNextResponse) ticket.nextResponseDueAt = null;
    if (effects.startNextResponse && policy) ticket.nextResponseDueAt = toLuxon(nextResponseDue(now, policy, runtime.ctx));
    if (effects.fulfil) {
        ticket.solvedAt = at;
        ticket.nextResponseDueAt = null;
    }
    if (effects.reopen) {
        ticket.reopenedCount += 1;
        if (!ticket.assigneePlatformUserId && ticket.lastAssigneePlatformUserId) {
            ticket.assigneePlatformUserId = ticket.lastAssigneePlatformUserId;
        }
    }
    if (effects.close) ticket.closedAt = at;
    ticket.status = result.to;
}
