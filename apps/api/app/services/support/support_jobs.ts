import logger from "@adonisjs/core/services/logger";
import { DateTime } from "luxon";

import SupportTicket from "#models/support_ticket";
import { notifyOperatorText } from "#services/platform/operator_notifier";
import { deleteAttachmentObject } from "#services/support/attachment_storage";
import { ACTIVE_DUE_SQL } from "#services/support/console_tickets";
import { admin, withShopContext } from "#services/support/operator_context";
import { addBusinessDays } from "#services/support/sla_calendar";
import { warnAt } from "#services/support/sla_policy";
import { applyTransition, loadSlaRuntime, pausedOnClock, policyFor, type SlaRuntime } from "#services/support/sla_service";
import { revokeTicketImpersonation } from "#services/support/ticket_impersonation";
import { nudgeTicket } from "#services/support/ticket_live";
import { dispatchSupportNotify, supportNotifyConfig } from "#services/support/ticket_notifier";
import { SUPPORT_LIMITS, transition, type TicketEvent, type TicketPriority } from "#services/support/ticket_rules";
import { writeEvent } from "#services/support/ticket_service";
import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * Raayti Support's background work (`docs/support.md` §4 "Jobs"), each run by a locked job:
 *
 * - {@link sweepSla} (every 2 minutes): breach stamps (first response, next response — re-stamped
 *   for each new target —, resolution) with an internal event, the 75 % warning, operator alerts on
 *   Bale / ops SMS (capped per sweep), and the catch-up of a «still unread» SMS whose delayed job was
 *   lost (a restart: the in-process delay is not durable).
 * - {@link runLifecycle} (hourly): the day-3 «منتظر پاسخ شما» reminder, the day-7 auto-solve, the
 *   auto-close 5 days after solved, waking snoozed tickets and expiring temporary panel access.
 * - {@link computeResponseStats} (daily): the median business-minute first response per priority
 *   over the last 14 days (`support_stats`, the shop's «معمولاً در … پاسخ می‌دهیم»).
 * - {@link prunePendingUploads} (daily): uploads never sent after 24 hours.
 *
 * Each ticket is changed inside its own shop context (`withShopContext`), so one failure never undoes
 * the rest; the scans themselves are global reads on `postgres_admin`.
 */

const BATCH = 200;
/** Operator alerts per sweep (more are summarised in one line). */
const ALERTS_PER_SWEEP = 10;

type Due = "first" | "next" | "resolution";

const DUE_LABEL_FA: Record<Due, string> = {
    first: "اولین پاسخ",
    next: "پاسخ بعدی",
    resolution: "حل",
};

/** The SLA chip's English target name in events. */
const DUE_TARGET: Record<Due, string> = { first: "first_response", next: "next_response", resolution: "resolution" };

interface SweepRow {
    id: number | string;
    tenant_id: number | string;
    number: number | string;
    priority: string;
    shop: string;
    created_at: Date;
    first_responded_at: Date | null;
    first_response_due_at: Date | null;
    next_response_due_at: Date | null;
    resolution_due_at: Date | null;
    last_customer_message_at: Date | null;
    sla_paused_minutes: number | string | null;
    sla_paused_calendar_minutes: number | string | null;
    awaiting_since: Date | null;
    reminded_at: Date | null;
}

/** One page of the tickets matching `sql`, after `afterId` (the scan's cursor). */
const ticketPage = (sql: string, bindings: Array<Date | string | number>, afterId: number) =>
    admin()
        .rawQuery(
            `SELECT support_tickets.id, support_tickets.tenant_id, support_tickets.number, support_tickets.priority,
                    support_tickets.created_at, support_tickets.first_responded_at, support_tickets.first_response_due_at,
                    support_tickets.next_response_due_at, support_tickets.resolution_due_at,
                    support_tickets.last_customer_message_at, support_tickets.sla_paused_minutes,
                    support_tickets.sla_paused_calendar_minutes,
                    support_tickets.awaiting_since, support_tickets.reminded_at, t.name AS shop
               FROM support_tickets JOIN tenants t ON t.id = support_tickets.tenant_id
              WHERE (${sql}) AND support_tickets.id > ?
              ORDER BY support_tickets.id ASC LIMIT ${BATCH}`,
            [...bindings, afterId],
        )
        .then((result) => result.rows as SweepRow[]);

/**
 * Runs `fn` on every ticket matching `sql`, each in its own shop context with the row locked. The scan
 * pages through ids with a cursor until it is exhausted, so rows that are not due yet can never crowd
 * newer ones out of a fixed batch. `due` is a cheap pre-check on the scanned row (no transaction is
 * opened for a row it rejects); the runtime it gets is read on `postgres_admin`, once per shop.
 */
async function eachTicket(
    sql: string,
    bindings: Array<Date | string | number>,
    fn: (ticket: SupportTicket, runtime: SlaRuntime, row: SweepRow) => Promise<boolean>,
    due?: (row: SweepRow, runtime: SlaRuntime) => boolean,
): Promise<number> {
    const runtimes = new Map<number, SlaRuntime>();
    const runtimeOf = async (tenantId: number) => {
        let runtime = runtimes.get(tenantId);
        if (!runtime) {
            runtime = await loadSlaRuntime(admin(), tenantId);
            runtimes.set(tenantId, runtime);
        }
        return runtime;
    };
    let changed = 0;
    let cursor = 0;
    for (;;) {
        const rows = await ticketPage(sql, bindings, cursor);
        for (const row of rows) {
            const tenantId = Number(row.tenant_id);
            try {
                const runtime = await runtimeOf(tenantId);
                if (due && !due(row, runtime)) continue;
                const did = await withShopContext(tenantId, async () => {
                    const ticket = await SupportTicket.query()
                        .where("tenant_id", String(tenantId))
                        .where("id", Number(row.id))
                        .forUpdate()
                        .first();
                    if (!ticket) return false;
                    return fn(ticket, runtime, row);
                });
                if (did) changed += 1;
            } catch (error) {
                logger.error({ err: error, ticketId: row.id }, "support job: ticket skipped");
            }
        }
        if (rows.length < BATCH) break;
        cursor = Number(rows.at(-1)!.id);
    }
    return changed;
}

const js = (value: DateTime | null) => (value ? value.toJSDate() : null);

/** Which due times have passed and are not stamped yet. */
export function pendingBreaches(
    ticket: {
        firstRespondedAt: Date | null;
        firstResponseDueAt: Date | null;
        nextResponseDueAt: Date | null;
        resolutionDueAt: Date | null;
        slaFirstBreachedAt: Date | null;
        slaNextBreachedAt: Date | null;
        slaResolutionBreachedAt: Date | null;
        slaPausedSince: Date | null;
    },
    now: Date,
): Due[] {
    const out: Due[] = [];
    if (!ticket.firstRespondedAt && ticket.firstResponseDueAt && ticket.firstResponseDueAt <= now && !ticket.slaFirstBreachedAt)
        out.push("first");
    if (
        ticket.nextResponseDueAt &&
        ticket.nextResponseDueAt <= now &&
        (!ticket.slaNextBreachedAt || ticket.slaNextBreachedAt < ticket.nextResponseDueAt)
    )
        out.push("next");
    if (ticket.resolutionDueAt && ticket.resolutionDueAt <= now && !ticket.slaResolutionBreachedAt && !ticket.slaPausedSince)
        out.push("resolution");
    return out;
}

/** The due columns the 75 % warning reads. */
export interface WarnFields {
    priority: TicketPriority;
    createdAt: Date;
    firstRespondedAt: Date | null;
    firstResponseDueAt: Date | null;
    nextResponseDueAt: Date | null;
    resolutionDueAt: Date | null;
    lastCustomerMessageAt: Date | null;
    slaPausedMinutes: number;
    slaPausedCalendarMinutes: number;
}

const date = (value: Date | string | null | undefined): Date | null => (value ? new Date(value) : null);

function warnFieldsOfRow(row: SweepRow): WarnFields {
    return {
        priority: row.priority as TicketPriority,
        createdAt: new Date(row.created_at),
        firstRespondedAt: date(row.first_responded_at),
        firstResponseDueAt: date(row.first_response_due_at),
        nextResponseDueAt: date(row.next_response_due_at),
        resolutionDueAt: date(row.resolution_due_at),
        lastCustomerMessageAt: date(row.last_customer_message_at),
        slaPausedMinutes: Number(row.sla_paused_minutes ?? 0),
        slaPausedCalendarMinutes: Number(row.sla_paused_calendar_minutes ?? 0),
    };
}

function warnFieldsOf(ticket: SupportTicket): WarnFields {
    return {
        priority: ticket.priority,
        createdAt: ticket.createdAt.toJSDate(),
        firstRespondedAt: js(ticket.firstRespondedAt),
        firstResponseDueAt: js(ticket.firstResponseDueAt),
        nextResponseDueAt: js(ticket.nextResponseDueAt),
        resolutionDueAt: js(ticket.resolutionDueAt),
        lastCustomerMessageAt: js(ticket.lastCustomerMessageAt),
        slaPausedMinutes: ticket.slaPausedMinutes,
        slaPausedCalendarMinutes: ticket.slaPausedCalendarMinutes,
    };
}

/** The target a ticket is racing now and when the sweep warns about it, or `null`. */
export function activeWarning(
    input: SupportTicket | WarnFields,
    runtime: SlaRuntime,
): { due: Due; dueAt: Date; warnAt: Date } | null {
    const ticket = input instanceof SupportTicket ? warnFieldsOf(input) : input;
    const policy = policyFor(runtime, ticket.priority);
    if (!policy) return null;
    const created = ticket.createdAt;
    const candidates: Array<{ due: Due; dueAt: Date; warnAt: Date }> = [];
    if (!ticket.firstRespondedAt && ticket.firstResponseDueAt) {
        candidates.push({
            due: "first",
            dueAt: ticket.firstResponseDueAt,
            warnAt: warnAt(created, policy.firstResponseMin, policy.clock, runtime.ctx),
        });
    }
    if (ticket.nextResponseDueAt) {
        const start = ticket.lastCustomerMessageAt ?? created;
        candidates.push({
            due: "next",
            dueAt: ticket.nextResponseDueAt,
            warnAt: warnAt(start, policy.nextResponseMin, policy.clock, runtime.ctx),
        });
    }
    if (ticket.resolutionDueAt) {
        candidates.push({
            due: "resolution",
            dueAt: ticket.resolutionDueAt,
            warnAt: warnAt(created, policy.resolutionMin + pausedOnClock(ticket, policy), policy.clock, runtime.ctx),
        });
    }
    candidates.sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime());
    return candidates[0] ?? null;
}

/** One SLA sweep. Returns what it did (for logs and tests). */
export async function sweepSla(
    now = new Date(),
): Promise<{ breached: number; warned: number; unreadSms: number; alerts: number }> {
    const alerts: string[] = [];

    const breached = await eachTicket(
        `support_tickets.status IN ('new', 'open', 'on_hold') AND NOT support_tickets.spam AND (
            (support_tickets.first_responded_at IS NULL AND support_tickets.first_response_due_at <= ? AND support_tickets.sla_first_breached_at IS NULL)
         OR (support_tickets.next_response_due_at <= ? AND (support_tickets.sla_next_breached_at IS NULL
              OR support_tickets.sla_next_breached_at < support_tickets.next_response_due_at))
         OR (support_tickets.resolution_due_at <= ? AND support_tickets.sla_resolution_breached_at IS NULL
              AND support_tickets.sla_paused_since IS NULL))`,
        [now, now, now],
        async (ticket, _runtime, row) => {
            const dues = pendingBreaches(
                {
                    firstRespondedAt: js(ticket.firstRespondedAt),
                    firstResponseDueAt: js(ticket.firstResponseDueAt),
                    nextResponseDueAt: js(ticket.nextResponseDueAt),
                    resolutionDueAt: js(ticket.resolutionDueAt),
                    slaFirstBreachedAt: js(ticket.slaFirstBreachedAt),
                    slaNextBreachedAt: js(ticket.slaNextBreachedAt),
                    slaResolutionBreachedAt: js(ticket.slaResolutionBreachedAt),
                    slaPausedSince: js(ticket.slaPausedSince),
                },
                now,
            );
            if (dues.length === 0) return false;
            const stamp = DateTime.fromJSDate(now).toUTC();
            for (const due of dues) {
                if (due === "first") ticket.slaFirstBreachedAt = stamp;
                if (due === "next") ticket.slaNextBreachedAt = stamp;
                if (due === "resolution") ticket.slaResolutionBreachedAt = stamp;
            }
            await ticket.save();
            for (const due of dues) {
                await writeEvent(Number(ticket.id), "sla_breached", {
                    to: DUE_TARGET[due],
                    actorKind: "system",
                    actorId: null,
                    internal: true,
                });
            }
            alerts.push(`⏰ مهلت ${dues.map((d) => DUE_LABEL_FA[d]).join("، ")} تیکت #${ticket.number} (${row.shop}) گذشت.`);
            return true;
        },
    );

    const warned = await eachTicket(
        `${ACTIVE_DUE_SQL} > ? AND ${ACTIVE_DUE_SQL} <= ? AND support_tickets.sla_warned_at IS NULL`,
        [now, new Date(now.getTime() + 7 * 86_400_000)],
        async (ticket, runtime, row) => {
            const active = activeWarning(ticket, runtime);
            if (!active || active.dueAt <= now || active.warnAt > now) return false;
            ticket.slaWarnedAt = DateTime.fromJSDate(now).toUTC();
            await ticket.save();
            await writeEvent(Number(ticket.id), "sla_warned", {
                to: DUE_TARGET[active.due],
                actorKind: "system",
                actorId: null,
                internal: true,
                payload: { due_at: active.dueAt.toISOString() },
            });
            if (ticket.priority === "urgent") {
                alerts.push(`⚠️ تیکت فوری #${ticket.number} (${row.shop}) به مهلت ${DUE_LABEL_FA[active.due]} نزدیک است.`);
            }
            return true;
        },
        (row, runtime) => {
            const active = activeWarning(warnFieldsOfRow(row), runtime);
            return active !== null && active.dueAt > now && active.warnAt <= now;
        },
    );

    const unreadSms = await catchUpUnreadSms(now);

    let sent = 0;
    if (alerts.length > 0) {
        const lines = alerts.slice(0, ALERTS_PER_SWEEP);
        if (alerts.length > ALERTS_PER_SWEEP) lines.push(`و ${alerts.length - ALERTS_PER_SWEEP} مورد دیگر در کنسول.`);
        await notifyOperatorText(`رایتی پشتیبانی\n${lines.join("\n")}`, "support_sla").catch((error) =>
            logger.error({ err: error }, "support sla alert failed"),
        );
        sent = Math.min(alerts.length, ALERTS_PER_SWEEP);
    }
    return { breached, warned, unreadSms, alerts: sent };
}

/**
 * Re-queues the «still unread» SMS for operator replies whose wait ended more than 5 minutes ago and
 * whose marker is behind (the delayed job never ran). Replies older than two hours are left alone, and
 * so are solved tickets (the solved SMS already went out, and a reply that texts at once stamps the
 * marker itself).
 */
async function catchUpUnreadSms(now: Date): Promise<number> {
    const waitMs = supportNotifyConfig.unreadSmsDelayMs + 5 * 60_000;
    const rows = (
        await admin().rawQuery(
            `SELECT t.id, t.tenant_id, m.id AS message_id
               FROM support_tickets t
               JOIN LATERAL (
                    SELECT id, created_at FROM support_ticket_messages
                     WHERE tenant_id = t.tenant_id AND ticket_id = t.id AND author_kind = 'operator' AND visibility = 'public'
                     ORDER BY id DESC LIMIT 1) m ON true
              WHERE NOT t.spam AND t.priority <> 'urgent' AND t.status NOT IN ('solved', 'closed')
                AND t.last_operator_message_at > ? AND t.last_operator_message_at <= ?
                AND (t.unread_sms_message_id IS NULL OR t.unread_sms_message_id < m.id)
              LIMIT ${BATCH}`,
            [new Date(now.getTime() - 2 * 3_600_000), new Date(now.getTime() - waitMs)],
        )
    ).rows as Array<{ id: number | string; tenant_id: number | string; message_id: number | string }>;
    for (const row of rows) {
        dispatchSupportNotify({
            kind: "unread_sms",
            tenantId: Number(row.tenant_id),
            ticketId: Number(row.id),
            messageId: Number(row.message_id),
        });
    }
    return rows.length;
}

/** Moves a ticket by a system event with its status event. */
async function systemMove(
    ticket: SupportTicket,
    runtime: SlaRuntime,
    event: TicketEvent,
    now: Date,
    payload: Record<string, unknown>,
) {
    const result = transition(
        {
            status: ticket.status,
            firstRespondedAt: js(ticket.firstRespondedAt),
            nextResponseDueAt: js(ticket.nextResponseDueAt),
            solvedAt: js(ticket.solvedAt),
        },
        event,
    );
    applyTransition(ticket, result, runtime, now);
    ticket.version += 1;
    await ticket.save();
    await writeEvent(Number(ticket.id), "status", {
        from: result.from,
        to: result.to,
        actorKind: "system",
        actorId: null,
        payload,
    });
    return result;
}

/** One lifecycle pass. */
export async function runLifecycle(
    now = new Date(),
): Promise<{ reminded: number; autoSolved: number; autoClosed: number; woken: number; accessExpired: number }> {
    let reminded = 0;
    let autoSolved = 0;
    await eachTicket(
        `support_tickets.status = 'awaiting_customer' AND support_tickets.awaiting_since IS NOT NULL AND support_tickets.awaiting_since <= ?`,
        [new Date(now.getTime() - 86_400_000)],
        async (ticket, runtime) => {
            if (ticket.status !== "awaiting_customer" || !ticket.awaitingSince) return false;
            const since = ticket.awaitingSince.toJSDate();
            const { calendar, holidays } = runtime.ctx;
            if (now >= addBusinessDays(since, SUPPORT_LIMITS.autoSolveAfterBusinessDays, calendar, holidays)) {
                await systemMove(ticket, runtime, { kind: "auto_solve" }, now, { by: "auto_solve" });
                ticket.csatOperatorId ??= ticket.assigneePlatformUserId ?? null;
                await ticket.save();
                nudgeTicket(Number(ticket.id));
                if (!ticket.spam) {
                    dispatchSupportNotify({
                        kind: "members",
                        tenantId: Number(currentTenantId()),
                        ticketId: Number(ticket.id),
                        moment: "solved",
                    });
                }
                autoSolved += 1;
                return true;
            }
            if (
                !ticket.remindedAt &&
                now >= addBusinessDays(since, SUPPORT_LIMITS.reminderAfterBusinessDays, calendar, holidays)
            ) {
                ticket.remindedAt = DateTime.fromJSDate(now).toUTC();
                await ticket.save();
                await writeEvent(Number(ticket.id), "reminder", { actorKind: "system", actorId: null });
                if (!ticket.spam) {
                    dispatchSupportNotify({
                        kind: "members",
                        tenantId: Number(currentTenantId()),
                        ticketId: Number(ticket.id),
                        moment: "reminder",
                    });
                }
                reminded += 1;
                return true;
            }
            return false;
        },
        (row, runtime) => {
            if (!row.awaiting_since) return false;
            const since = new Date(row.awaiting_since);
            const { calendar, holidays } = runtime.ctx;
            const step = row.reminded_at
                ? SUPPORT_LIMITS.autoSolveAfterBusinessDays
                : Math.min(SUPPORT_LIMITS.reminderAfterBusinessDays, SUPPORT_LIMITS.autoSolveAfterBusinessDays);
            return now >= addBusinessDays(since, step, calendar, holidays);
        },
    );

    const autoClosed = await eachTicket(
        `support_tickets.status = 'solved' AND support_tickets.solved_at <= ?`,
        [new Date(now.getTime() - SUPPORT_LIMITS.closeAfterSolvedDays * 86_400_000)],
        async (ticket, runtime) => {
            if (ticket.status !== "solved") return false;
            await systemMove(ticket, runtime, { kind: "auto_close" }, now, { by: "auto_close" });
            nudgeTicket(Number(ticket.id));
            return true;
        },
    );

    const woken = await eachTicket(
        `support_tickets.snoozed_until IS NOT NULL AND support_tickets.snoozed_until <= ?`,
        [now],
        async (ticket) => {
            if (!ticket.snoozedUntil || ticket.snoozedUntil.toJSDate() > now) return false;
            const from = ticket.snoozedUntil.toUTC().toISO();
            ticket.snoozedUntil = null;
            await ticket.save();
            await writeEvent(Number(ticket.id), "snooze", { from, to: null, actorKind: "system", actorId: null, internal: true });
            return true;
        },
    );

    const accessExpired = await eachTicket(
        `support_tickets.access_granted_until IS NOT NULL AND support_tickets.access_granted_until <= ?`,
        [now],
        async (ticket) => {
            if (!ticket.accessGrantedUntil || ticket.accessGrantedUntil.toJSDate() > now) return false;
            ticket.accessGrantedUntil = null;
            await ticket.save();
            await revokeTicketImpersonation(Number(ticket.id), currentTrx());
            await writeEvent(Number(ticket.id), "access_revoked", {
                actorKind: "system",
                actorId: null,
                payload: { reason: "expired" },
            });
            nudgeTicket(Number(ticket.id));
            return true;
        },
    );

    return { reminded, autoSolved, autoClosed, woken, accessExpired };
}

/**
 * Median first response per priority over the last `windowDays` (into `support_stats`), each ticket
 * measured on its own policy's clock: business minutes, or wall minutes for urgent (24/7), so an
 * urgent ticket answered at 02:00 is not counted as answered at once.
 */
export async function computeResponseStats(now = new Date(), windowDays = 14): Promise<number> {
    const { loadSlaContext } = await import("#services/support/support_catalog");
    const { holidayIndex } = await import("#services/support/sla_calendar");
    const { BASE_SLA_TARGETS, clockMinutesBetween } = await import("#services/support/sla_policy");
    const { spread } = await import("#services/support/support_reports");
    const client = admin();
    const context = await loadSlaContext(client);
    const ctx = { calendar: context.calendar, holidays: holidayIndex(context.holidays) };
    const rows = (await client
        .from("support_tickets as t")
        .leftJoin("support_sla_policies as p", "p.id", "t.sla_policy_id")
        .whereNotNull("t.first_responded_at")
        .where("t.spam", false)
        .where("t.created_at", ">=", new Date(now.getTime() - windowDays * 86_400_000))
        .select("t.priority", "t.created_at", "t.first_responded_at", "p.clock")) as Array<{
        priority: string;
        created_at: Date;
        first_responded_at: Date;
        clock: string | null;
    }>;
    const byPriority = new Map<string, number[]>();
    for (const row of rows) {
        const fallback = BASE_SLA_TARGETS[row.priority as keyof typeof BASE_SLA_TARGETS]?.clock ?? "business";
        const clock = row.clock === "calendar" || row.clock === "business" ? row.clock : fallback;
        const minutes = clockMinutesBetween(new Date(row.created_at), new Date(row.first_responded_at), clock, ctx);
        const list = byPriority.get(row.priority) ?? [];
        list.push(minutes);
        byPriority.set(row.priority, list);
    }
    for (const priority of ["low", "normal", "high", "urgent"]) {
        const values = byPriority.get(priority) ?? [];
        const median = spread(values).p50;
        await client.rawQuery(
            `INSERT INTO support_stats (priority, median_first_response_min, sample_size, window_days, computed_at)
             VALUES (?, ?, ?, ?, now())
             ON CONFLICT (priority) DO UPDATE SET median_first_response_min = EXCLUDED.median_first_response_min,
                 sample_size = EXCLUDED.sample_size, window_days = EXCLUDED.window_days, computed_at = now()`,
            [priority, median === null ? null : Math.round(median), values.length, windowDays] as never,
        );
    }
    return rows.length;
}

/** Deletes uploads never attached to a message after the pending TTL (rows, then objects). */
export async function prunePendingUploads(now = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - SUPPORT_LIMITS.pendingUploadTtlHours * 3_600_000);
    const rows = (await admin()
        .from("support_ticket_attachments")
        .whereNull("message_id")
        .where("created_at", "<", cutoff)
        .limit(500)
        .select("id", "disk_key")) as Array<{ id: number | string; disk_key: string }>;
    if (rows.length === 0) return 0;
    await admin()
        .from("support_ticket_attachments")
        .whereIn(
            "id",
            rows.map((row) => Number(row.id)),
        )
        .delete();
    for (const row of rows) {
        await deleteAttachmentObject(row.disk_key).catch((error) =>
            logger.warn({ err: error, key: row.disk_key }, "support prune: object delete failed"),
        );
    }
    return rows.length;
}
