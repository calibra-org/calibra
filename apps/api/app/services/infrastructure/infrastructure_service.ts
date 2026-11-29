import logger from "@adonisjs/core/services/logger";

import type { ContainerRow } from "#services/infrastructure/docker_probe";
import type { HostSnapshot } from "#services/infrastructure/host_probe";
import { memo } from "#services/infrastructure/memo";
import {
    type PgVitals,
    readDbSize,
    readLongQueries,
    readPgTables,
    readPgVacuum,
    readPgVitals,
    readTopStatements,
} from "#services/infrastructure/postgres_probe";
import {
    readCronRuns,
    readFailedJobs,
    readQueueStats,
    readSchedules,
    readWorkers,
    type QueueStats,
    type WorkerBeat,
} from "#services/infrastructure/queue_probe";
import type { RedisSnapshot } from "#services/infrastructure/redis_probe";
import { requestStats } from "#services/infrastructure/request_window";
import { type InfraRange, readSeries, type Series } from "#services/infrastructure/samples";
import { infraSources, reasonOf, type UnavailableReason } from "#services/infrastructure/sources";
import { describeBucket, readMediaTotals } from "#services/infrastructure/storage_probe";
import { band, type InfraLevel, levelFor, seriesBands, worstLevel } from "#services/infrastructure/thresholds";
import env from "#start/env";

/**
 * Composes the console's Infrastructure responses from the probes. Every probe result is memoised
 * process-wide for a few seconds (see the `TTL` table), so N console tabs polling every 10s cost
 * the box one round trip per source per window, not N. Each section degrades independently: a
 * dead Docker proxy turns only the containers section into `{ available: false, reason }`.
 */

export type Section<T> = ({ available: true; reason: null } & T) | { available: false; reason: UnavailableReason };

const TTL = {
    overview: 5_000,
    host: 5_000,
    containers: 10_000,
    pgVitals: 5_000,
    dbSize: 5 * 60_000,
    pgTables: 15 * 60_000,
    pgVacuum: 15 * 60_000,
    longQueries: 10_000,
    statements: 60_000,
    redis: 5_000,
    queueStats: 5_000,
    failedJobs: 10_000,
    schedules: 30_000,
    workers: 15_000,
    cron: 60_000,
    media: 10 * 60_000,
    backup: 60_000,
    series1h: 15_000,
    seriesLong: 60_000,
} as const;

async function section<T extends object>(fn: () => Promise<T>): Promise<Section<T>> {
    try {
        const data = await fn();
        return { available: true, reason: null, ...data };
    } catch (error) {
        const reason = reasonOf(error);
        if (reason === "error") logger.warn({ err: error }, "infrastructure: probe failed");
        return { available: false, reason };
    }
}

/* ------------------------------------------------------------------ cached probe readers */

export const cached = {
    host: () => memo("infra:host", TTL.host, () => infraSources.host()),
    containers: () => memo("infra:containers", TTL.containers, () => infraSources.containers(), 2 * 60_000),
    redis: () => memo("infra:redis", TTL.redis, () => infraSources.redis()),
    backup: () => memo("infra:backup", TTL.backup, () => infraSources.backup()),
    pgVitals: () => memo("infra:pg:vitals", TTL.pgVitals, readPgVitals),
    dbSize: () => memo("infra:pg:size", TTL.dbSize, readDbSize),
    pgTables: () => memo("infra:pg:tables", TTL.pgTables, () => readPgTables()),
    pgVacuum: () => memo("infra:pg:vacuum", TTL.pgVacuum, () => readPgVacuum()),
    longQueries: () => memo("infra:pg:long", TTL.longQueries, () => readLongQueries()),
    statements: () => memo("infra:pg:statements", TTL.statements, () => readTopStatements()),
    queueStats: () => memo("infra:queues", TTL.queueStats, () => readQueueStats()),
    failedJobs: () => memo("infra:failed", TTL.failedJobs, () => readFailedJobs()),
    schedules: () => memo("infra:schedules", TTL.schedules, readSchedules),
    workers: () => memo("infra:workers", TTL.workers, readWorkers),
    cron: () => memo("infra:cron", TTL.cron, readCronRuns),
    media: () => memo("infra:media", TTL.media, () => readMediaTotals()),
};

/* ------------------------------------------------------------------ TPS from consecutive vitals */

let lastXact: { at: number; total: number } | null = null;
let lastTps: number | null = null;

/** Transactions/sec between the two most recent distinct vitals readings (any caller). */
export function trackTps(vitals: PgVitals, now = Date.now()): number | null {
    if (lastXact && now - lastXact.at >= 1000) {
        const delta = vitals.xact_total - lastXact.total;
        lastTps = delta >= 0 ? delta / ((now - lastXact.at) / 1000) : null;
        lastXact = { at: now, total: vitals.xact_total };
    } else if (!lastXact) {
        lastXact = { at: now, total: vitals.xact_total };
    }
    return lastTps;
}

/* ------------------------------------------------------------------ section builders */

/** Runnable jobs waiting in one queue (what the `queue.depth` series and its band measure). */
function depthOf(q: QueueStats): number {
    return q.pending + q.active + q.delayed;
}

function isProblemContainer(c: ContainerRow): boolean {
    return c.state === "restarting" || c.health === "unhealthy";
}

async function postgresSummary() {
    const [vitals, size] = await Promise.all([cached.pgVitals(), cached.dbSize().catch(() => null)]);
    return { ...vitals, size_bytes: size, tps: trackTps(vitals) };
}

async function queuesSummary(): Promise<{ queues: QueueStats[]; workers: WorkerBeat[]; driver: string }> {
    const [queues, workers] = await Promise.all([cached.queueStats(), cached.workers()]);
    return { queues, workers, driver: env.get("QUEUE_DRIVER") };
}

async function backupSummary() {
    const last = await cached.backup();
    const ageHours = last ? (Date.now() - Date.parse(last.finished_at)) / 3_600_000 : null;
    return { last, age_hours: ageHours === null ? null : Math.round(ageHours * 10) / 10 };
}

function bucketInfo() {
    return describeBucket({
        endpoint: env.get("MEDIA_S3_ENDPOINT"),
        bucket: env.get("MEDIA_S3_BUCKET"),
        publicUrl: env.get("MEDIA_PUBLIC_URL"),
    });
}

const APP_SERVICES = ["api", "worker", "scheduler", "platform", "admin", "web"] as const;

function appSection(containers: ContainerRow[] | null) {
    const mem = process.memoryUsage();
    const images = containers
        ? APP_SERVICES.flatMap((service) => {
              const row = containers.find((c) => c.service === service);
              return row ? [{ service, image: row.image, tag: row.tag, revision: row.revision, state: row.state }] : [];
          })
        : null;
    return {
        version: env.get("CALIBRA_VERSION") ?? null,
        node_version: process.version,
        uptime_seconds: Math.round(process.uptime()),
        pid: process.pid,
        rss_bytes: mem.rss,
        heap_used_bytes: mem.heapUsed,
        environment: env.get("NODE_ENV"),
        requests: requestStats(5, true),
        images,
    };
}

/* ------------------------------------------------------------------ checks */

export interface InfraCheck {
    key: string;
    level: InfraLevel;
    value: number | null;
    label: string | null;
}

function buildChecks(input: {
    host: Section<HostSnapshot>;
    containers: Section<{ items: ContainerRow[] }>;
    postgres: Section<PgVitals & { size_bytes: number | null; tps: number | null }>;
    redis: Section<RedisSnapshot>;
    queues: Section<{ queues: QueueStats[]; workers: WorkerBeat[]; driver: string }>;
    backups: Section<{ age_hours: number | null }>;
    errorRate: number | null;
    p95Ms: number | null;
}): InfraCheck[] {
    const checks: InfraCheck[] = [];
    const { host, containers, postgres, redis, queues, backups } = input;
    if (host.available) {
        checks.push({ key: "cpu", level: levelFor(host.cpu_ratio, band("cpu")), value: host.cpu_ratio, label: null });
        checks.push({
            key: "memory",
            level: levelFor(host.memory.used_ratio, band("memory")),
            value: host.memory.used_ratio,
            label: null,
        });
        for (const disk of host.disks) {
            checks.push({
                key: "disk",
                level: levelFor(disk.used_ratio, band("disk")),
                value: disk.used_ratio,
                label: disk.label,
            });
        }
    }
    if (containers.available) {
        const bad = containers.items.filter(isProblemContainer);
        checks.push({
            key: "containers",
            level: bad.length > 0 ? "critical" : "ok",
            value: bad.length,
            label: bad.map((c) => c.service ?? c.name).join(", ") || null,
        });
    }
    if (postgres.available) {
        const ratio = postgres.max_connections > 0 ? postgres.connections.total / postgres.max_connections : null;
        checks.push({ key: "db_connections", level: levelFor(ratio, band("dbConnections")), value: ratio, label: null });
    }
    if (redis.available && redis.max_memory_bytes) {
        const ratio = redis.used_memory_bytes / redis.max_memory_bytes;
        checks.push({ key: "redis_memory", level: levelFor(ratio, band("redisMemory")), value: ratio, label: null });
    }
    if (queues.available) {
        const oldest = Math.max(0, ...queues.queues.map((q) => q.oldest_pending_seconds ?? 0));
        checks.push({
            key: "queue_oldest",
            level: levelFor(oldest, band("oldestPendingSeconds")),
            value: oldest,
            label: null,
        });
        const deepest = [...queues.queues].sort((a, b) => depthOf(b) - depthOf(a))[0];
        if (deepest) {
            checks.push({
                key: "queue_depth",
                level: levelFor(depthOf(deepest), band("queueDepth")),
                value: depthOf(deepest),
                label: deepest.name,
            });
        }
        const failed = queues.queues.reduce((sum, q) => sum + q.failed_last_hour, 0);
        checks.push({
            key: "failed_jobs",
            level: levelFor(failed, band("failedJobsLastHour")),
            value: failed,
            label: null,
        });
        if (queues.driver === "database") {
            const newest = queues.workers[0]?.last_seen_at;
            const silence = newest ? (Date.now() - Date.parse(newest)) / 1000 : null;
            checks.push({
                key: "worker",
                level: silence === null ? "critical" : levelFor(silence, band("workerSilenceSeconds")),
                value: silence === null ? null : Math.round(silence),
                label: null,
            });
        }
    }
    if (backups.available) {
        checks.push({
            key: "backup_age",
            level: backups.age_hours === null ? "critical" : levelFor(backups.age_hours, band("backupAgeHours")),
            value: backups.age_hours,
            label: null,
        });
    }
    checks.push({
        key: "error_rate",
        level: levelFor(input.errorRate, band("errorRate")),
        value: input.errorRate,
        label: null,
    });
    checks.push({
        key: "latency",
        level: levelFor(input.p95Ms, band("p95Ms")),
        value: input.p95Ms,
        label: null,
    });
    return checks;
}

/* ------------------------------------------------------------------ public API */

/** One snapshot feeding the console header pills and every Overview tile. */
export function overview() {
    return memo("infra:overview", TTL.overview, async () => {
        const [host, containersRaw, postgres, redis, queues, backups, storage] = await Promise.all([
            section(() => cached.host()),
            section(async () => ({ items: await cached.containers() })),
            section(postgresSummary),
            section(() => cached.redis()),
            section(queuesSummary),
            section(backupSummary),
            section(async () => {
                const media = await cached.media();
                return { objects: media.objects, variants: media.variants, bytes: media.bytes, bucket: bucketInfo() };
            }),
        ]);
        const appInfo = appSection(containersRaw.available ? containersRaw.items : null);
        const checks = buildChecks({
            host,
            containers: containersRaw,
            postgres,
            redis,
            queues,
            backups,
            errorRate: appInfo.requests.error_rate,
            p95Ms: appInfo.requests.p95_ms,
        });
        const containers: Section<{ total: number; running: number; problems: string[] }> = containersRaw.available
            ? {
                  available: true,
                  reason: null,
                  total: containersRaw.items.length,
                  running: containersRaw.items.filter((c) => c.state === "running").length,
                  problems: containersRaw.items.filter(isProblemContainer).map((c) => c.service ?? c.name),
              }
            : containersRaw;
        return {
            generated_at: new Date().toISOString(),
            status: { level: worstLevel(checks.map((c) => c.level)), checks },
            host,
            containers,
            postgres,
            redis,
            queues,
            storage,
            backups,
            app: appInfo,
        };
    });
}

/** Containers tab: every stack container with live stats. */
export async function containersDetail() {
    return {
        generated_at: new Date().toISOString(),
        project: env.get("INFRA_COMPOSE_PROJECT") ?? null,
        containers: await section(async () => ({ items: await cached.containers() })),
    };
}

/** Database tab: vitals + size + bounded lists. */
export async function databaseDetail() {
    const [summary, tables, vacuum, longQueries, statements] = await Promise.all([
        section(postgresSummary),
        section(async () => ({ items: await cached.pgTables() })),
        section(async () => ({ items: await cached.pgVacuum() })),
        section(async () => ({ items: await cached.longQueries() })),
        cached.statements(),
    ]);
    return {
        generated_at: new Date().toISOString(),
        summary,
        tables,
        vacuum,
        long_queries: longQueries,
        statements:
            statements.status === "ok"
                ? { status: "ok" as const, items: statements.rows }
                : { status: statements.status, items: [] },
    };
}

/** Redis & Queues tab. */
export async function queuesDetail() {
    const [redis, queues, failed, schedules, cron] = await Promise.all([
        section(() => cached.redis()),
        section(queuesSummary),
        section(async () => ({ items: await cached.failedJobs() })),
        section(async () => ({ items: await cached.schedules() })),
        section(async () => ({ items: await cached.cron() })),
    ]);
    return { generated_at: new Date().toISOString(), redis, queues, failed_jobs: failed, schedules, cron };
}

/** Storage & Backups tab. */
export async function storageDetail() {
    const [media, backups] = await Promise.all([section(() => cached.media()), section(backupSummary)]);
    return { generated_at: new Date().toISOString(), bucket: bucketInfo(), media, backups };
}

/* ------------------------------------------------------------------ timeseries */

export const SERIES_GROUPS = {
    overview: ["host.cpu_ratio", "host.mem_ratio", "host.disk_ratio", "http.rate", "http.p95_ms", "http.error_rate"],
    containers: ["container.cpu_ratio", "container.mem_bytes"],
    database: ["pg.db_bytes", "pg.connections", "pg.connections_active", "pg.tps"],
    queues: ["queue.depth", "redis.used_bytes", "redis.ops"],
    storage: ["storage.media_bytes"],
} as const;

export type SeriesGroup = keyof typeof SERIES_GROUPS;

/** Keep only the `limit` label sets with the highest average for a multi-series key. */
function topSeries(series: Series[], key: string, limit: number): Series[] {
    const matching = series.filter((s) => s.key === key);
    const avg = (s: Series) => s.points.reduce((sum, p) => sum + p.v, 0) / Math.max(1, s.points.length);
    return matching.sort((a, b) => avg(b) - avg(a)).slice(0, limit);
}

/** Bucketed series for one tab (one request per tab, never one per chart). */
export function timeseries(group: SeriesGroup, range: InfraRange) {
    return memo(`infra:series:${group}:${range}`, range === "1h" ? TTL.series1h : TTL.seriesLong, async () => {
        const keys = [...SERIES_GROUPS[group]];
        let series = await readSeries(keys, range);
        if (group === "containers") {
            series = [...topSeries(series, "container.cpu_ratio", 5), ...topSeries(series, "container.mem_bytes", 5)];
        }
        const maxConnections =
            group === "database"
                ? await cached.pgVitals().then(
                      (v) => v.max_connections,
                      () => null,
                  )
                : null;
        return {
            group,
            range,
            generated_at: new Date().toISOString(),
            series,
            thresholds: seriesBands(keys, { maxConnections }),
        };
    });
}
