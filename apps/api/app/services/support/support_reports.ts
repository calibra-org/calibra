import { admin } from "#services/support/operator_context";
import { businessMinutesBetween, holidayIndex, TEHRAN_UTC_OFFSET_MINUTES } from "#services/support/sla_calendar";
import { loadSlaContext } from "#services/support/support_catalog";

/**
 * Raayti Support's console reports (`docs/support.md` §3 "Reports"): the KPI strip, created /
 * solved / backlog per day, first response and resolution (median and p90, business and calendar
 * minutes), SLA attainment, replies to resolve, reopen rate, CSAT (%great − %unhappy), deflection,
 * breakdowns by topic, team, operator and plan tier, and the Tehran weekday × hour heatmap. Medians,
 * never means. Computed in one pass over the window's tickets (capped) on `postgres_admin`.
 */

const DAY_MS = 86_400_000;
const MAX_TICKETS = 20_000;

/** The `p`-th percentile (0–1) of sorted-ascending numbers, nearest rank; `null` when empty. */
export function percentile(sorted: readonly number[], p: number): number | null {
    if (sorted.length === 0) return null;
    const rank = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
    return sorted[rank]!;
}

/** Median and p90 of unsorted numbers. */
export function spread(values: number[]): { p50: number | null; p90: number | null; n: number } {
    const sorted = [...values].sort((a, b) => a - b);
    return { p50: percentile(sorted, 0.5), p90: percentile(sorted, 0.9), n: sorted.length };
}

/** CSAT score: %great − %unhappy, rounded, over rated tickets (scores 1 unhappy · 2 okay · 3 great). */
export function csatScore(scores: readonly number[]): number | null {
    if (scores.length === 0) return null;
    const great = scores.filter((s) => s === 3).length;
    const unhappy = scores.filter((s) => s === 1).length;
    return Math.round(((great - unhappy) / scores.length) * 100);
}

/** A Tehran calendar day `YYYY-MM-DD` of an instant. */
export function tehranDay(at: Date): string {
    return new Date(at.getTime() + TEHRAN_UTC_OFFSET_MINUTES * 60_000).toISOString().slice(0, 10);
}

/** Tehran weekday with Saturday = 0 … Friday = 6, and hour 0–23. */
export function tehranSlot(at: Date): { weekday: number; hour: number } {
    const local = new Date(at.getTime() + TEHRAN_UTC_OFFSET_MINUTES * 60_000);
    return { weekday: (local.getUTCDay() + 1) % 7, hour: local.getUTCHours() };
}

interface Row {
    id: string | number;
    tenant_id: string | number;
    status: string;
    priority: string;
    category_key: string;
    team_key: string | null;
    assignee_platform_user_id: string | number | null;
    csat_operator_id: string | number | null;
    created_at: Date;
    first_responded_at: Date | null;
    first_response_due_at: Date | null;
    resolution_due_at: Date | null;
    solved_at: Date | null;
    sla_first_breached_at: Date | null;
    sla_next_breached_at: Date | null;
    sla_resolution_breached_at: Date | null;
    sla_paused_minutes: number;
    reopened_count: number;
    csat_score: number | null;
    plan_key: string | null;
    replies: number;
}

interface Bucket {
    key: string;
    created: number;
    solved: number;
    frt: number[];
    resolution: number[];
    csat: number[];
    sla_total: number;
    sla_met: number;
}

const bucket = (key: string): Bucket => ({
    key,
    created: 0,
    solved: 0,
    frt: [],
    resolution: [],
    csat: [],
    sla_total: 0,
    sla_met: 0,
});

function closeBucket(b: Bucket) {
    return {
        key: b.key,
        created: b.created,
        solved: b.solved,
        first_response_p50: spread(b.frt).p50,
        resolution_p50: spread(b.resolution).p50,
        csat_score: csatScore(b.csat),
        csat_count: b.csat.length,
        sla_attainment: b.sla_total ? Math.round((b.sla_met / b.sla_total) * 1000) / 10 : null,
    };
}

/**
 * Deflection: «مشکلم حل شد» clicks before a ticket was sent, over those plus the tickets opened in
 * the window.
 */
export function deflectionOf(deflected: number, created: number) {
    const total = deflected + created;
    return { deflected, tickets: created, rate: total ? Math.round((deflected / total) * 1000) / 10 : null };
}

/** `PlatformSupportReport`. `from` inclusive, `to` exclusive, both instants. */
export async function supportReport(window: { from: Date; to: Date }) {
    const client = admin();
    const ctx = await loadSlaContext(client);
    const sla = { calendar: ctx.calendar, holidays: holidayIndex(ctx.holidays) };
    const rows = (
        await client.rawQuery(
            `SELECT t.id, t.tenant_id, t.status, t.priority, t.category_key, t.team_key, t.assignee_platform_user_id,
                    t.csat_operator_id, t.created_at, t.first_responded_at, t.first_response_due_at, t.resolution_due_at,
                    t.solved_at, t.sla_first_breached_at, t.sla_next_breached_at, t.sla_resolution_breached_at,
                    t.sla_paused_minutes, t.reopened_count, t.csat_score, p.key AS plan_key,
                    (SELECT count(*)::int FROM support_ticket_messages m
                      WHERE m.ticket_id = t.id AND m.tenant_id = t.tenant_id
                        AND m.author_kind = 'operator' AND m.visibility = 'public') AS replies
               FROM support_tickets t
               JOIN tenants s ON s.id = t.tenant_id
               LEFT JOIN plans p ON p.id = s.plan_id
              WHERE NOT t.spam AND t.merged_into_id IS NULL
                AND ((t.created_at >= ? AND t.created_at < ?) OR (t.solved_at >= ? AND t.solved_at < ?))
              ORDER BY t.created_at ASC
              LIMIT ?`,
            [window.from, window.to, window.from, window.to, MAX_TICKETS],
        )
    ).rows as Row[];

    const operators = new Map(
        ((await client.from("platform_users").select("id", "name")) as Array<{ id: number | string; name: string }>).map(
            (row) => [String(row.id), row.name],
        ),
    );

    const inWindow = (at: Date | null) => !!at && at >= window.from && at < window.to;
    const days = new Map<string, { created: number; solved: number }>();
    for (let t = window.from.getTime(); t < window.to.getTime(); t += DAY_MS)
        days.set(tehranDay(new Date(t)), { created: 0, solved: 0 });

    const frtBusiness: number[] = [];
    const frtCalendar: number[] = [];
    const resBusiness: number[] = [];
    const resCalendar: number[] = [];
    const replies: number[] = [];
    const csat: number[] = [];
    let slaTotal = 0;
    let slaMet = 0;
    let solvedCount = 0;
    let reopened = 0;
    const byTopic = new Map<string, Bucket>();
    const byTeam = new Map<string, Bucket>();
    const byOperator = new Map<string, Bucket>();
    const byTier = new Map<string, Bucket>();
    const heat: number[][] = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));

    const slices = (row: Row): Bucket[] => {
        const operatorId = row.csat_operator_id ?? row.assignee_platform_user_id;
        const pick = (map: Map<string, Bucket>, key: string) => {
            let b = map.get(key);
            if (!b) map.set(key, (b = bucket(key)));
            return b;
        };
        return [
            pick(byTopic, row.category_key),
            pick(byTeam, row.team_key ?? "none"),
            pick(byOperator, operatorId === null ? "none" : String(operatorId)),
            pick(byTier, row.plan_key ?? "none"),
        ];
    };

    for (const row of rows) {
        const created = new Date(row.created_at);
        const targets = slices(row);
        if (inWindow(created)) {
            const day = days.get(tehranDay(created));
            if (day) day.created += 1;
            const slot = tehranSlot(created);
            heat[slot.weekday]![slot.hour]! += 1;
            for (const b of targets) b.created += 1;
            if (row.first_responded_at) {
                const first = new Date(row.first_responded_at);
                const business = businessMinutesBetween(created, first, sla.calendar, sla.holidays);
                frtBusiness.push(business);
                frtCalendar.push(Math.max(0, Math.round((first.getTime() - created.getTime()) / 60_000)));
                for (const b of targets) b.frt.push(business);
            }
            if (row.first_response_due_at) {
                slaTotal += 1;
                const met = !row.sla_first_breached_at && !row.sla_next_breached_at && !row.sla_resolution_breached_at;
                if (met) slaMet += 1;
                for (const b of targets) {
                    b.sla_total += 1;
                    if (met) b.sla_met += 1;
                }
            }
        }
        if (row.solved_at && inWindow(new Date(row.solved_at))) {
            const solved = new Date(row.solved_at);
            solvedCount += 1;
            const day = days.get(tehranDay(solved));
            if (day) day.solved += 1;
            const business = Math.max(
                0,
                businessMinutesBetween(created, solved, sla.calendar, sla.holidays) - row.sla_paused_minutes,
            );
            resBusiness.push(business);
            resCalendar.push(Math.max(0, Math.round((solved.getTime() - created.getTime()) / 60_000)));
            replies.push(Number(row.replies));
            if (row.reopened_count > 0) reopened += 1;
            for (const b of targets) {
                b.solved += 1;
                b.resolution.push(business);
            }
            if (row.csat_score !== null) {
                csat.push(Number(row.csat_score));
                for (const b of targets) b.csat.push(Number(row.csat_score));
            }
        }
    }

    const backlogRow = (await client
        .from("support_tickets")
        .whereNotIn("status", ["solved", "closed"])
        .where("spam", false)
        .select(
            client.raw("count(*)::int AS open"),
            client.raw(
                `count(*) FILTER (WHERE (first_responded_at IS NULL AND first_response_due_at < now())
                    OR next_response_due_at < now() OR resolution_due_at < now())::int AS breached`,
            ),
        )
        .first()) as { open: number; breached: number };
    const deflection = (await client
        .from("support_deflections")
        .where("created_at", ">=", window.from)
        .where("created_at", "<", window.to)
        .select(client.raw("count(*)::int AS deflected"))
        .first()) as { deflected: number } | null;
    const createdInWindow = rows.filter((row) => inWindow(new Date(row.created_at))).length;
    const today = tehranDay(new Date());
    const frtToday = rows
        .filter((row) => row.first_responded_at && tehranDay(new Date(row.first_responded_at)) === today)
        .map((row) =>
            businessMinutesBetween(new Date(row.created_at), new Date(row.first_responded_at!), sla.calendar, sla.holidays),
        );
    const csat30 = (await client
        .from("support_tickets")
        .whereNotNull("csat_score")
        .where("csat_at", ">=", new Date(Date.now() - 30 * DAY_MS))
        .select("csat_score")) as Array<{ csat_score: number }>;

    let backlog = backlogRow.open;
    const series = [...days.entries()].map(([day, counts]) => ({ day, ...counts, backlog: 0 }));
    for (let i = series.length - 1; i >= 0; i -= 1) {
        series[i]!.backlog = backlog;
        backlog = Math.max(0, backlog - series[i]!.created + series[i]!.solved);
    }

    return {
        range: { from: window.from.toISOString(), to: window.to.toISOString() },
        truncated: rows.length >= MAX_TICKETS,
        kpis: {
            open_backlog: backlogRow.open,
            breached_now: backlogRow.breached,
            first_response_today_p50: spread(frtToday).p50,
            csat_30d: csatScore(csat30.map((row) => Number(row.csat_score))),
        },
        series,
        first_response: { business: spread(frtBusiness), calendar: spread(frtCalendar) },
        resolution: { business: spread(resBusiness), calendar: spread(resCalendar) },
        sla_attainment: slaTotal ? Math.round((slaMet / slaTotal) * 1000) / 10 : null,
        replies_to_resolve: spread(replies).p50,
        reopen_rate: solvedCount ? Math.round((reopened / solvedCount) * 1000) / 10 : null,
        csat: {
            score: csatScore(csat),
            count: csat.length,
            great: csat.filter((s) => s === 3).length,
            okay: csat.filter((s) => s === 2).length,
            unhappy: csat.filter((s) => s === 1).length,
        },
        deflection: deflectionOf(deflection?.deflected ?? 0, createdInWindow),
        by_topic: [...byTopic.values()].map(closeBucket),
        by_team: [...byTeam.values()].map(closeBucket),
        by_operator: [...byOperator.values()].map((b) => ({ ...closeBucket(b), name: operators.get(b.key) ?? null })),
        by_tier: [...byTier.values()].map(closeBucket),
        heatmap: heat,
    };
}
