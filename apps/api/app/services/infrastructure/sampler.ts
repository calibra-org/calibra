import db from "@adonisjs/lucid/services/db";
import { performance } from "node:perf_hooks";

import { transitions } from "#services/infrastructure/health_events";
import { cached, overview, trackTps } from "#services/infrastructure/infrastructure_service";
import { clearMemo } from "#services/infrastructure/memo";
import { readQueueStats } from "#services/infrastructure/queue_probe";
import { requestStats } from "#services/infrastructure/request_window";
import { type SampleRow, writeSamples } from "#services/infrastructure/samples";
import { readTenantUsage, writeUsageSnapshot } from "#services/infrastructure/tenant_usage";

/**
 * The 60-second time-series sampler. One tick = a handful of cheap reads → one batched INSERT.
 *
 * **Single sampler, whatever the replica count.** A tick first claims its minute in a short
 * `postgres_admin` transaction that takes `pg_try_advisory_xact_lock(INFRA_SAMPLER_LOCK)` (a replica
 * that loses the race skips), skips when a `sampler.claim` row landed in the last 50s (so replicas
 * whose intervals drift apart still produce one tick per minute), and writes the claim row. The
 * lock is released by that commit — no session lock pinned to a pooled connection, and nothing is
 * held while the probes run.
 *
 * **Cost tiers.** Every tick: `/proc` reads + statfs, Postgres catalog vitals, one Redis `INFO`, one
 * grouped count over `queue_jobs`, the in-memory request window, and (when configured) the Docker
 * proxy for the stack's containers. Every 5th tick: `pg_database_size`. Every 60th tick: the media
 * aggregate and the per-shop usage snapshot (`readTenantUsage` → `tenant_usage_samples`, timed as
 * `sampler.usage_ms`). Per-shop traffic is not the sampler's job — every replica flushes its own
 * additive 5-minute window (`TenantRequestStats.flushTraffic`). Per-table sizes are never sampled — the Database tab reads them on a 15-minute memo.
 * The tick's own wall time and CPU time are stored as `sampler.tick_ms` / `sampler.cpu_ms`, so the
 * cost stays observable.
 */

/** Ticks between two per-shop usage snapshots (`tenant_usage_samples`, the hourly heavy tier). */
export const USAGE_EVERY = 60;

/** Arbitrary, stable advisory-lock id for the sampler ("INFRA" on a phone keypad + 1). */
export const INFRA_SAMPLER_LOCK = 463_721;

let tickIndex = 0;

export interface TickResult {
    sampled: boolean;
    rows: number;
    ms: number;
}

/** Gather one tick's samples. Each source is optional — a failing one just contributes nothing. */
export async function collectSamples(index: number): Promise<SampleRow[]> {
    const rows: SampleRow[] = [];
    const settle = <T>(promise: Promise<T>): Promise<T | null> => promise.catch(() => null);

    clearMemo("infra:host");
    clearMemo("infra:pg:vitals");
    clearMemo("infra:redis");
    clearMemo("infra:containers");
    if (index % 5 === 0) clearMemo("infra:pg:size");
    if (index % 60 === 0) clearMemo("infra:media");

    const [host, vitals, size, redis, queues, containers, media] = await Promise.all([
        settle(cached.host()),
        settle(cached.pgVitals()),
        index % 5 === 0 ? settle(cached.dbSize()) : Promise.resolve(null),
        settle(cached.redis()),
        settle(readQueueStats()),
        settle(cached.containers()),
        index % 60 === 0 ? settle(cached.media()) : Promise.resolve(null),
    ]);

    if (host) {
        if (host.cpu_ratio !== null) rows.push({ key: "host.cpu_ratio", value: host.cpu_ratio });
        rows.push({ key: "host.mem_used_bytes", value: host.memory.used_bytes });
        rows.push({ key: "host.mem_ratio", value: host.memory.used_ratio });
        rows.push({ key: "host.load1", value: host.load.one });
        for (const disk of host.disks) {
            rows.push({ key: "host.disk_used_bytes", value: disk.used_bytes, labels: { disk: disk.label } });
            rows.push({ key: "host.disk_ratio", value: disk.used_ratio, labels: { disk: disk.label } });
        }
    }
    if (vitals) {
        rows.push({ key: "pg.connections", value: vitals.connections.total });
        rows.push({ key: "pg.connections_active", value: vitals.connections.active });
        const tps = trackTps(vitals);
        if (tps !== null) rows.push({ key: "pg.tps", value: tps });
    }
    if (size !== null) rows.push({ key: "pg.db_bytes", value: size });
    if (redis) {
        rows.push({ key: "redis.used_bytes", value: redis.used_memory_bytes });
        rows.push({ key: "redis.ops", value: redis.ops_per_sec });
    }
    if (queues) {
        for (const q of queues) {
            rows.push({ key: "queue.depth", value: q.pending + q.active + q.delayed, labels: { queue: q.name } });
        }
    }
    const http = requestStats(1);
    rows.push({ key: "http.rate", value: http.rate_per_sec });
    if (http.p95_ms !== null) rows.push({ key: "http.p95_ms", value: http.p95_ms });
    if (http.error_rate !== null) rows.push({ key: "http.error_rate", value: http.error_rate });
    if (containers) {
        for (const c of containers) {
            const label = { container: c.service ?? c.name };
            if (c.cpu_ratio !== null) rows.push({ key: "container.cpu_ratio", value: c.cpu_ratio, labels: label });
            if (c.memory_used_bytes !== null)
                rows.push({ key: "container.mem_bytes", value: c.memory_used_bytes, labels: label });
        }
    }
    if (media) rows.push({ key: "storage.media_bytes", value: media.bytes });
    return rows;
}

/** Run one tick under the advisory lock (see module doc). */
export async function runSamplerTick(): Promise<TickResult> {
    const started = performance.now();
    const cpuStart = process.cpuUsage();
    /**
     * Claim the minute in a millisecond-long transaction (advisory lock + "claimed in the last 50s?"
     * + a `sampler.claim` row), then collect with no connection held — the Docker / Redis round trips
     * never pin a pooled Postgres connection.
     */
    const claimedAt = await db.connection("postgres_admin").transaction(async (trx) => {
        const lock = (await trx.rawQuery(`SELECT pg_try_advisory_xact_lock(?) AS ok`, [INFRA_SAMPLER_LOCK])).rows[0];
        if (!lock?.ok) return null;
        const recent = (
            await trx.rawQuery(
                `SELECT 1 FROM infra_samples WHERE key = 'sampler.claim' AND ts > now() - interval '50 seconds' LIMIT 1`,
            )
        ).rows;
        if (recent.length > 0) return null;
        const at = new Date();
        await writeSamples([{ key: "sampler.claim", value: process.pid }], at, trx);
        return at;
    });
    if (!claimedAt) return { sampled: false, rows: 0, ms: 0 };

    const index = tickIndex;
    tickIndex += 1;
    const rows = await collectSamples(index);
    /** Health-check level changes for the incident timeline (only transitions are written). */
    const snapshot = await overview().catch(() => null);
    if (snapshot) rows.push(...(await transitions(snapshot.status.checks).catch(() => [])));
    let tenantRows = 0;
    if (index % USAGE_EVERY === 0) {
        const usageStarted = performance.now();
        const snapshot = await readTenantUsage().catch(() => null);
        if (snapshot) {
            tenantRows = await writeUsageSnapshot(snapshot).catch(() => 0);
            clearMemo("infra:tenant");
        }
        rows.push({ key: "sampler.usage_ms", value: Math.round((performance.now() - usageStarted) * 10) / 10 });
    }
    const ms = performance.now() - started;
    const cpu = process.cpuUsage(cpuStart);
    rows.push({ key: "sampler.tick_ms", value: Math.round(ms * 10) / 10 });
    rows.push({ key: "sampler.cpu_ms", value: Math.round((cpu.user + cpu.system) / 100) / 10 });
    const written = await writeSamples(rows, claimedAt);
    return { sampled: true, rows: written + 1 + tenantRows, ms };
}

/** Test seam: restart the slow-cadence counters. */
export function resetSamplerState(): void {
    tickIndex = 0;
}
