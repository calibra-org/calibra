import {
    addBusinessMinutes,
    type BusinessCalendar,
    businessMinutesBetween,
    type Holiday,
    type HolidayIndex,
    holidayIndex,
} from "#services/support/sla_calendar";
import { SUPPORT_LIMITS, TICKET_PRIORITIES, type TicketPriority } from "#services/support/ticket_rules";

/**
 * SLA targets per plan tier × priority (`support_sla_policies`) and the pure due-time maths on top
 * of the business calendar (`docs/support.md` §4, owner decisions §7.2).
 *
 * Owner's numbers: first response in business hours — urgent 1 h, high 4 h, normal 8 h, low 16 h on
 * the base plan; higher plans twice as fast; urgent runs on the calendar clock (24/7, on-call). The
 * owner set first-response targets only; next-response and resolution defaults are ours (below),
 * every value is editable in the console, and the seed never overwrites an edited row.
 */

/** How a target's minutes are counted. */
export const SLA_CLOCKS = ["business", "calendar"] as const;
export type SlaClock = (typeof SLA_CLOCKS)[number];

/** One row of the policy matrix. */
export interface SlaPolicy {
    id?: number;
    planTier: string;
    priority: TicketPriority;
    firstResponseMin: number;
    nextResponseMin: number;
    resolutionMin: number;
    clock: SlaClock;
}

/** The plan every unknown or missing tier falls back to (the base plan). */
export const BASE_PLAN_TIER = "starter";

/**
 * How much faster each plan tier is than the base plan (a multiplier on every target). The keys are
 * `subscription_plans.key`. Higher plans are twice as fast (owner decision §7.2).
 */
export const PLAN_TIER_SLA_MULTIPLIER: Readonly<Record<string, number>> = {
    starter: 1,
    growth: 0.5,
    scale: 0.5,
};

/** Base-plan targets, in minutes of the priority's clock. */
export const BASE_SLA_TARGETS: Readonly<Record<TicketPriority, Omit<SlaPolicy, "planTier" | "priority">>> = {
    urgent: { firstResponseMin: 60, nextResponseMin: 60, resolutionMin: 8 * 60, clock: "calendar" },
    high: { firstResponseMin: 4 * 60, nextResponseMin: 4 * 60, resolutionMin: 2 * 9 * 60, clock: "business" },
    normal: { firstResponseMin: 8 * 60, nextResponseMin: 8 * 60, resolutionMin: 5 * 9 * 60, clock: "business" },
    low: { firstResponseMin: 16 * 60, nextResponseMin: 16 * 60, resolutionMin: 10 * 9 * 60, clock: "business" },
};

/** The default matrix the system seed inserts: every plan tier × priority. */
export function defaultSlaMatrix(tiers: readonly string[] = Object.keys(PLAN_TIER_SLA_MULTIPLIER)): SlaPolicy[] {
    const rows: SlaPolicy[] = [];
    for (const planTier of tiers) {
        const factor = PLAN_TIER_SLA_MULTIPLIER[planTier] ?? 1;
        for (const priority of TICKET_PRIORITIES) {
            const base = BASE_SLA_TARGETS[priority];
            rows.push({
                planTier,
                priority,
                firstResponseMin: Math.max(1, Math.round(base.firstResponseMin * factor)),
                nextResponseMin: Math.max(1, Math.round(base.nextResponseMin * factor)),
                resolutionMin: Math.max(1, Math.round(base.resolutionMin * factor)),
                clock: base.clock,
            });
        }
    }
    return rows;
}

/**
 * The policy for a shop's plan tier and a ticket's priority: the exact row, else the base plan's
 * row for that priority, else `null` (no SLA: the ticket simply has no due times).
 */
export function resolvePolicy(
    policies: readonly SlaPolicy[],
    planTier: string | null | undefined,
    priority: TicketPriority,
): SlaPolicy | null {
    const exact = policies.find((p) => p.planTier === planTier && p.priority === priority);
    if (exact) return exact;
    return policies.find((p) => p.planTier === BASE_PLAN_TIER && p.priority === priority) ?? null;
}

/** The calendar context every due computation needs. */
export interface SlaContext {
    calendar: BusinessCalendar;
    holidays: readonly Holiday[] | HolidayIndex;
}

/** `minutes` of `clock` after `start`. */
export function addClockMinutes(start: Date, minutes: number, clock: SlaClock, ctx: SlaContext): Date {
    if (clock === "calendar") return new Date(start.getTime() + Math.max(0, minutes) * 60_000);
    return addBusinessMinutes(start, minutes, ctx.calendar, ctx.holidays);
}

/** Whole minutes of `clock` between `a` and `b` (0 when `b <= a`). */
export function clockMinutesBetween(a: Date, b: Date, clock: SlaClock, ctx: SlaContext): number {
    if (clock === "calendar") return Math.max(0, Math.floor((b.getTime() - a.getTime()) / 60_000));
    return businessMinutesBetween(a, b, ctx.calendar, ctx.holidays);
}

/** The due times a ticket's policy implies, from its ORIGINAL timestamps (never from "now"). */
export interface TicketDues {
    firstResponseDueAt: Date;
    resolutionDueAt: Date;
}

/**
 * Due times from the ticket's creation and the minutes it has spent paused waiting on the shop.
 * A priority or policy change re-runs this from the same `createdAt`, so dues move with the new
 * targets but a breach already stamped is never undone (§4: never backdate a breach).
 */
export function computeDues(input: { createdAt: Date; policy: SlaPolicy; pausedMinutes: number }, ctx: SlaContext): TicketDues {
    const index = holidayIndex(ctx.holidays);
    const local: SlaContext = { calendar: ctx.calendar, holidays: index };
    return {
        firstResponseDueAt: addClockMinutes(input.createdAt, input.policy.firstResponseMin, input.policy.clock, local),
        resolutionDueAt: addClockMinutes(
            input.createdAt,
            input.policy.resolutionMin + Math.max(0, input.pausedMinutes),
            input.policy.clock,
            local,
        ),
    };
}

/** The next-response due time for a member message at `messageAt`. */
export function nextResponseDue(messageAt: Date, policy: SlaPolicy, ctx: SlaContext): Date {
    return addClockMinutes(messageAt, policy.nextResponseMin, policy.clock, ctx);
}

/**
 * Minutes paused between `pausedSince` and `resumedAt`, counted on the policy's clock (business
 * minutes for business policies, so a weekend wait costs nothing; wall minutes for urgent).
 */
export function pausedMinutes(pausedSince: Date, resumedAt: Date, policy: SlaPolicy | null, ctx: SlaContext): number {
    return clockMinutesBetween(pausedSince, resumedAt, policy?.clock ?? "business", ctx);
}

/** When the sweep warns: {@link SUPPORT_LIMITS.slaWarnRatio} of the target after `start`. */
export function warnAt(start: Date, targetMinutes: number, clock: SlaClock, ctx: SlaContext): Date {
    return addClockMinutes(start, Math.ceil(targetMinutes * SUPPORT_LIMITS.slaWarnRatio), clock, ctx);
}

/** A due time's state for chips and the sweep. */
export type SlaState = "none" | "ok" | "due_soon" | "breached";

export function slaState(due: Date | null, warn: Date | null, now: Date): SlaState {
    if (!due) return "none";
    if (now.getTime() >= due.getTime()) return "breached";
    if (warn && now.getTime() >= warn.getTime()) return "due_soon";
    return "ok";
}
