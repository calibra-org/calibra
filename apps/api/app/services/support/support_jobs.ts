import logger from "@adonisjs/core/services/logger";
import { DateTime } from "luxon";

import SupportTicket from "#models/support_ticket";
import { notifyOperatorText } from "#services/platform/operator_notifier";
import { deleteAttachmentObject } from "#services/support/attachment_storage";
import { ACTIVE_DUE_SQL } from "#services/support/console_tickets";
import { admin, withShopContext } from "#services/support/operator_context";
import { addBusinessDays } from "#services/support/sla_calendar";
import { warnAt } from "#services/support/sla_policy";
import { applyTransition, loadSlaRuntime, policyFor, type SlaRuntime } from "#services/support/sla_service";
import { nudgeTicket } from "#services/support/ticket_live";
import { dispatchSupportNotify, supportNotifyConfig } from "#services/support/ticket_notifier";
import { SUPPORT_LIMITS, transition, type TicketEvent } from "#services/support/ticket_rules";
import { writeEvent } from "#services/support/ticket_service";
import { currentTenantId } from "#services/tenant_context";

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
}

/** Runs `fn` per ticket in its shop context, swallowing (and logging) one ticket's failure. */
async function eachTicket(
    rows: SweepRow[],
    fn: (ticket: SupportTicket, runtime: SlaRuntime) => Promise<boolean>,
): Promise<number> {
    const runtimes = new Map<number, SlaRuntime>();
    let changed = 0;
    for (const row of rows) {
        const tenantId = Number(row.tenant_id);
        try {
            const did = await withShopContext(tenantId, async (trx) => {
                const ticket = await SupportTicket.query()
                    .where("tenant_id", String(tenantId))
                    .where("id", Number(row.id))
                    .forUpdate()
                    .first();
                if (!ticket) return false;
                let runtime = runtimes.get(tenantId);
                if (!runtime) {
                    runtime = await loadSlaRuntime(trx, currentTenantId());
                    runtimes.set(tenantId, runtime);
                }
                return fn(ticket, runtime);
            });
            if (did) changed += 1;
        } catch (error) {
            logger.error({ err: error, ticketId: row.id }, "support job: ticket skipped");
        }
    }
    return changed;
}

const ticketRows = (sql: string, bindings: Array<Date | string | number> = []) =>
    admin()
        .rawQuery(
            `SELECT support_tickets.id, support_tickets.tenant_id, support_tickets.number, support_tickets.priority, t.name AS shop
               FROM support_tickets JOIN tenants t ON t.id = support_tickets.tenant_id
              WHERE ${sql}
              ORDER BY support_tickets.id ASC LIMIT ${BATCH}`,
            bindings,
        )
        .then((result) => result.rows as SweepRow[]);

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

/** The target a ticket is racing now and when the sweep warns about it, or `null`. */
export function activeWarning(ticket: SupportTicket, runtime: SlaRuntime): { due: Due; dueAt: Date; warnAt: Date } | null {
    const policy = policyFor(runtime, ticket.priority);
    if (!policy) return null;
    const created = ticket.createdAt.toJSDate();
    const candidates: Array<{ due: Due; dueAt: Date; warnAt: Date }> = [];
    if (!ticket.firstRespondedAt && ticket.firstResponseDueAt) {
        candidates.push({
            due: "first",
            dueAt: ticket.firstResponseDueAt.toJSDate(),
            warnAt: warnAt(created, policy.firstResponseMin, policy.clock, runtime.ctx),
        });
    }
    if (ticket.nextResponseDueAt) {
        const start = js(ticket.lastCustomerMessageAt) ?? created;
        candidates.push({
            due: "next",
            dueAt: ticket.nextResponseDueAt.toJSDate(),
            warnAt: warnAt(start, policy.nextResponseMin, policy.clock, runtime.ctx),
        });
    }
    if (ticket.resolutionDueAt) {
        candidates.push({
            due: "resolution",
            dueAt: ticket.resolutionDueAt.toJSDate(),
            warnAt: warnAt(created, policy.resolutionMin + ticket.slaPausedMinutes, policy.clock, runtime.ctx),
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

    const breachRows = await ticketRows(
        `support_tickets.status IN ('new', 'open', 'on_hold') AND NOT support_tickets.spam AND (
            (support_tickets.first_responded_at IS NULL AND support_tickets.first_response_due_at <= ? AND support_tickets.sla_first_breached_at IS NULL)
         OR (support_tickets.next_response_due_at <= ? AND (support_tickets.sla_next_breached_at IS NULL
              OR support_tickets.sla_next_breached_at < support_tickets.next_response_due_at))
         OR (support_tickets.resolution_due_at <= ? AND support_tickets.sla_resolution_breached_at IS NULL
              AND support_tickets.sla_paused_since IS NULL))`,
        [now, now, now],
    );
    const breached = await eachTicket(breachRows, async (ticket) => {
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
        const row = breachRows.find((r) => Number(r.id) === Number(ticket.id));
        alerts.push(`⏰ مهلت ${dues.map((d) => DUE_LABEL_FA[d]).join("، ")} تیکت #${ticket.number} (${row?.shop ?? ""}) گذشت.`);
        return true;
    });

    const warnRows = await ticketRows(
        `${ACTIVE_DUE_SQL} > ? AND ${ACTIVE_DUE_SQL} <= ? AND support_tickets.sla_warned_at IS NULL`,
        [now, new Date(now.getTime() + 7 * 86_400_000)],
    );
    const warned = await eachTicket(warnRows, async (ticket, runtime) => {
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
            const row = warnRows.find((r) => Number(r.id) === Number(ticket.id));
            alerts.push(`⚠️ تیکت فوری #${ticket.number} (${row?.shop ?? ""}) به مهلت ${DUE_LABEL_FA[active.due]} نزدیک است.`);
        }
        return true;
    });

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
 * whose marker is behind (the delayed job never ran). Replies older than two hours are left alone.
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
              WHERE NOT t.spam AND t.priority <> 'urgent' AND t.status <> 'closed'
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
    const awaiting = await ticketRows(
        `support_tickets.status = 'awaiting_customer' AND support_tickets.awaiting_since IS NOT NULL AND support_tickets.awaiting_since <= ?`,
        [new Date(now.getTime() - 86_400_000)],
    );
    let reminded = 0;
    let autoSolved = 0;
    await eachTicket(awaiting, async (ticket, runtime) => {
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
        if (!ticket.remindedAt && now >= addBusinessDays(since, SUPPORT_LIMITS.reminderAfterBusinessDays, calendar, holidays)) {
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
    });

    const solved = await ticketRows(`support_tickets.status = 'solved' AND support_tickets.solved_at <= ?`, [
        new Date(now.getTime() - SUPPORT_LIMITS.closeAfterSolvedDays * 86_400_000),
    ]);
    const autoClosed = await eachTicket(solved, async (ticket, runtime) => {
        if (ticket.status !== "solved") return false;
        await systemMove(ticket, runtime, { kind: "auto_close" }, now, { by: "auto_close" });
        nudgeTicket(Number(ticket.id));
        return true;
    });

    const snoozed = await ticketRows(`support_tickets.snoozed_until IS NOT NULL AND support_tickets.snoozed_until <= ?`, [now]);
    const woken = await eachTicket(snoozed, async (ticket) => {
        if (!ticket.snoozedUntil || ticket.snoozedUntil.toJSDate() > now) return false;
        const from = ticket.snoozedUntil.toUTC().toISO();
        ticket.snoozedUntil = null;
        await ticket.save();
        await writeEvent(Number(ticket.id), "snooze", { from, to: null, actorKind: "system", actorId: null, internal: true });
        return true;
    });

    const access = await ticketRows(
        `support_tickets.access_granted_until IS NOT NULL AND support_tickets.access_granted_until <= ?`,
        [now],
    );
    const accessExpired = await eachTicket(access, async (ticket) => {
        if (!ticket.accessGrantedUntil || ticket.accessGrantedUntil.toJSDate() > now) return false;
        ticket.accessGrantedUntil = null;
        await ticket.save();
        await writeEvent(Number(ticket.id), "access_revoked", {
            actorKind: "system",
            actorId: null,
            payload: { reason: "expired" },
        });
        nudgeTicket(Number(ticket.id));
        return true;
    });

    return { reminded, autoSolved, autoClosed, woken, accessExpired };
}

/** Median business-minute first response per priority over the last `windowDays` (into `support_stats`). */
export async function computeResponseStats(now = new Date(), windowDays = 14): Promise<number> {
    const { loadSlaContext } = await import("#services/support/support_catalog");
    const { businessMinutesBetween, holidayIndex } = await import("#services/support/sla_calendar");
    const { spread } = await import("#services/support/support_reports");
    const client = admin();
    const context = await loadSlaContext(client);
    const holidays = holidayIndex(context.holidays);
    const rows = (await client
        .from("support_tickets")
        .whereNotNull("first_responded_at")
        .where("spam", false)
        .where("created_at", ">=", new Date(now.getTime() - windowDays * 86_400_000))
        .select("priority", "created_at", "first_responded_at")) as Array<{
        priority: string;
        created_at: Date;
        first_responded_at: Date;
    }>;
    const byPriority = new Map<string, number[]>();
    for (const row of rows) {
        const minutes = businessMinutesBetween(
            new Date(row.created_at),
            new Date(row.first_responded_at),
            context.calendar,
            holidays,
        );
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
