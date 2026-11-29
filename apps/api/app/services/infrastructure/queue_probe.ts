import db from "@adonisjs/lucid/services/db";

import { latestByLabel } from "#services/infrastructure/samples";

/**
 * Queue + worker + scheduler figures from the database queue driver's own tables (`queue_jobs`,
 * `queue_schedules`) and from heartbeat / cron rows in `infra_samples`.
 *
 * `queue_jobs` holds runnable rows plus the history retained by `config/queue.ts`
 * (`removeOnComplete` 1h, `removeOnFail` 7d), so one grouped scan over a small table answers depth,
 * oldest-pending age and last-hour throughput. A pending job's `score` is
 * `priority × 1e13 + enqueued_at_ms`; `score % 1e13` recovers the enqueue time.
 */

/** The queues every worker consumes (`deploy/compose.yaml` worker command). */
export const QUEUES = ["default", "imports", "exports", "messages"] as const;

const SCORE_MULTIPLIER = 10_000_000_000_000;

export interface QueueStats {
    name: string;
    pending: number;
    active: number;
    delayed: number;
    failed_retained: number;
    failed_last_hour: number;
    completed_last_hour: number;
    oldest_pending_seconds: number | null;
}

export interface FailedJob {
    id: string;
    queue: string;
    job: string | null;
    attempts: number | null;
    failed_at: string | null;
    error: string | null;
}

export interface ScheduleRow {
    id: string;
    job: string;
    status: string;
    cron: string | null;
    every_seconds: number | null;
    timezone: string;
    last_run_at: string | null;
    next_run_at: string | null;
    run_count: number;
}

export interface WorkerBeat {
    worker: string;
    last_seen_at: string;
    queues: string | null;
}

export interface CronRun {
    job: string;
    last_run_at: string;
    ok: boolean;
    duration_ms: number;
}

function admin() {
    return db.connection("postgres_admin");
}

function iso(ms: unknown): string | null {
    const n = Number(ms);
    return Number.isFinite(n) && n > 0 ? new Date(n).toISOString() : null;
}

/** Per-queue counts (every known queue listed, zero-filled). */
export async function readQueueStats(now = Date.now()): Promise<QueueStats[]> {
    const hourAgo = now - 3_600_000;
    const rows = (
        await admin().rawQuery(
            `SELECT queue,
                    count(*) FILTER (WHERE status = 'pending')::int AS pending,
                    count(*) FILTER (WHERE status = 'active')::int AS active,
                    count(*) FILTER (WHERE status = 'delayed')::int AS delayed,
                    count(*) FILTER (WHERE status = 'failed')::int AS failed_total,
                    count(*) FILTER (WHERE status = 'failed' AND finished_at >= ?)::int AS failed_hour,
                    count(*) FILTER (WHERE status = 'completed' AND finished_at >= ?)::int AS completed_hour,
                    min(score % ?::bigint) FILTER (WHERE status = 'pending') AS oldest_pending_ms
             FROM queue_jobs
             GROUP BY queue`,
            [hourAgo, hourAgo, SCORE_MULTIPLIER],
        )
    ).rows as Array<Record<string, string | number | null>>;
    const byQueue = new Map(rows.map((r) => [String(r.queue), r]));
    const names = [...new Set([...QUEUES, ...byQueue.keys()])];
    return names.map((name) => {
        const r = byQueue.get(name);
        const oldest = r?.oldest_pending_ms === null || r?.oldest_pending_ms === undefined ? null : Number(r.oldest_pending_ms);
        return {
            name,
            pending: Number(r?.pending ?? 0),
            active: Number(r?.active ?? 0),
            delayed: Number(r?.delayed ?? 0),
            failed_retained: Number(r?.failed_total ?? 0),
            failed_last_hour: Number(r?.failed_hour ?? 0),
            completed_last_hour: Number(r?.completed_hour ?? 0),
            oldest_pending_seconds: oldest !== null && oldest > 0 ? Math.max(0, Math.round((now - oldest) / 1000)) : null,
        };
    });
}

/** Newest failed jobs with their error (payload never read beyond the job name + attempts). */
export async function readFailedJobs(limit = 20): Promise<FailedJob[]> {
    const rows = (
        await admin().rawQuery(
            `SELECT id, queue, left(data, 4000) AS data, left(error, 600) AS error, finished_at
             FROM queue_jobs WHERE status = 'failed'
             ORDER BY finished_at DESC NULLS LAST
             LIMIT ?`,
            [limit],
        )
    ).rows as Array<Record<string, string | null>>;
    return rows.map((r) => {
        let job: string | null = null;
        let attempts: number | null = null;
        try {
            const parsed = JSON.parse(String(r.data)) as { name?: unknown; attempts?: unknown };
            job = typeof parsed.name === "string" ? parsed.name : null;
            attempts = typeof parsed.attempts === "number" ? parsed.attempts : null;
        } catch {
            const match = /"name"\s*:\s*"([^"]{1,120})"/.exec(String(r.data));
            job = match ? match[1] : null;
        }
        return {
            id: String(r.id),
            queue: String(r.queue),
            job,
            attempts,
            failed_at: iso(r.finished_at),
            error: r.error ? String(r.error).replace(/\s+/g, " ").slice(0, 500) : null,
        };
    });
}

/** Every registered queue schedule (`start/schedules.ts`) with its last / next run. */
export async function readSchedules(): Promise<ScheduleRow[]> {
    const rows = (
        await admin().rawQuery(
            `SELECT id, name, status, cron_expression, every_ms, timezone, last_run_at, next_run_at, run_count
             FROM queue_schedules ORDER BY id LIMIT 50`,
        )
    ).rows as Array<Record<string, string | number | null>>;
    return rows.map((r) => ({
        id: String(r.id),
        job: String(r.name),
        status: String(r.status),
        cron: r.cron_expression ? String(r.cron_expression) : null,
        every_seconds: r.every_ms ? Math.round(Number(r.every_ms) / 1000) : null,
        timezone: String(r.timezone ?? "UTC"),
        last_run_at: iso(r.last_run_at),
        next_run_at: iso(r.next_run_at),
        run_count: Number(r.run_count ?? 0),
    }));
}

/** Workers seen in the last 24h (heartbeat rows written every 60s by each `queue:work`). */
export async function readWorkers(): Promise<WorkerBeat[]> {
    const rows = await latestByLabel("worker.heartbeat", "worker", 86_400);
    return rows
        .map((r) => ({ worker: r.label, last_seen_at: r.ts, queues: r.labels?.queues ?? null }))
        .sort((a, b) => b.last_seen_at.localeCompare(a.last_seen_at));
}

/** Last recorded run per cron command (`cart:purge`, `payments:reconcile`) within 7 days. */
export async function readCronRuns(): Promise<CronRun[]> {
    const rows = await latestByLabel("cron.run", "job", 7 * 86_400);
    return rows.map((r) => ({ job: r.label, last_run_at: r.ts, ok: r.labels?.ok !== "0", duration_ms: Math.round(r.value) }));
}
