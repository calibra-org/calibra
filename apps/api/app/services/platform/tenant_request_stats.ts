import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";

/** Ops calendar zone — usage days are Tehran days, matching the rollup and the console. */
const OPS_TZ = "Asia/Tehran";

interface Bucket {
    total: number;
    s5xx: number;
    admin: number;
    adminLogins: number;
    lastAdminAt: Date | null;
}

const ADMIN_PREFIX = "/api/v1/admin";

function emptyBucket(): Bucket {
    return { total: 0, s5xx: 0, admin: 0, adminLogins: 0, lastAdminAt: null };
}

/**
 * Minimal per-tenant request telemetry (spec §3.6). An in-process `Map<tenantId, Bucket>` fed by
 * `tenant_context_middleware` (after `next()`, only for a resolved + serving tenant — the early
 * 404 / 503 gate returns are never counted) and by the login / OTP controllers for shop-admin
 * sign-ins. `flush()` drains the map into `tenant_usage_daily` with **additive** upserts
 * (`value = value + EXCLUDED.value`), so several API replicas each flushing their own counts sum
 * correctly, and bumps `tenants.last_admin_activity_at` with `GREATEST` so it never moves back.
 *
 * Metrics written: `requests_total`, `requests_5xx`, `admin_requests`, `admin_logins`.
 *
 * It also keeps a 5-minute **traffic window** per shop (requests, 5xx, latency sum, slow count —
 * additive figures only, so replicas sum and a mean latency stays exact) that
 * {@link TenantRequestStats.flushTraffic} writes to `tenant_usage_samples` for the Usage views.
 *
 * Limitation: failed queue jobs are not attributable per tenant (`queue_jobs` carries no tenant
 * id), so the health score's jobs signal reads `product_imports` / `product_exports` statuses
 * instead of the queue tables.
 */
/** One shop's traffic inside the current 5-minute window (additive figures only). */
interface Traffic {
    requests: number;
    errors: number;
    latencyMsSum: number;
    slow: number;
}

/** Width of a traffic window in `tenant_usage_samples`. */
export const TRAFFIC_WINDOW_MS = 5 * 60_000;
/** Shops written per window per replica; the rest fold into `tenant_id = 0` (bounded cardinality). */
export const TRAFFIC_TENANT_CAP = 200;
/** A request slower than this counts as `slow`. */
export const SLOW_REQUEST_MS = 1000;
/** Finished windows kept in memory while Postgres is unreachable (one hour). */
const MAX_PENDING_WINDOWS = 12;

export class TenantRequestStats {
    private buckets = new Map<number, Bucket>();
    private traffic = new Map<number, Traffic>();
    /** Index of the open window (`-1` until the first request). */
    private trafficWindow = -1;
    /** Finished windows waiting for {@link flushTraffic}, oldest first. */
    private closedTraffic: Array<{ window: number; rows: Map<number, Traffic> }> = [];

    private bucket(tenantId: number): Bucket {
        let entry = this.buckets.get(tenantId);
        if (!entry) {
            entry = emptyBucket();
            this.buckets.set(tenantId, entry);
        }
        return entry;
    }

    /**
     * Count one served request. Admin requests (`/api/v1/admin/*`, status < 400) mark activity.
     * `durationMs` (when known) also feeds the 5-minute traffic window behind the Usage views.
     */
    record(tenantId: number, status: number, path: string, at: Date = new Date(), durationMs?: number): void {
        const entry = this.bucket(tenantId);
        entry.total += 1;
        if (status >= 500) entry.s5xx += 1;
        if (durationMs !== undefined) this.recordTraffic(tenantId, status, durationMs, at.getTime());
        if (status < 400 && (path === ADMIN_PREFIX || path.startsWith(`${ADMIN_PREFIX}/`))) {
            entry.admin += 1;
            if (!entry.lastAdminAt || entry.lastAdminAt < at) entry.lastAdminAt = at;
        }
    }

    /** Count a successful shop-admin sign-in (email/password or OTP). */
    recordAdminLogin(tenantId: number, at: Date = new Date()): void {
        const entry = this.bucket(tenantId);
        entry.adminLogins += 1;
        if (!entry.lastAdminAt || entry.lastAdminAt < at) entry.lastAdminAt = at;
    }

    /** Pending (unflushed) tenant count — for tests and shutdown logging. */
    get size(): number {
        return this.buckets.size;
    }

    /**
     * Drain the buffered counts into Postgres. The map is swapped out before the writes, so
     * requests landing mid-flush accumulate into a fresh map; on a write failure the drained
     * counts are merged back so the next tick retries them.
     */
    async flush(now: DateTime = DateTime.now()): Promise<number> {
        if (this.buckets.size === 0) return 0;
        const drained = this.buckets;
        this.buckets = new Map();
        const day = now.setZone(OPS_TZ).toISODate()!;
        try {
            await db.connection("postgres_admin").transaction(async (trx) => {
                for (const [tenantId, bucket] of drained) {
                    const metrics: Array<[string, number]> = [
                        ["requests_total", bucket.total],
                        ["requests_5xx", bucket.s5xx],
                        ["admin_requests", bucket.admin],
                        ["admin_logins", bucket.adminLogins],
                    ];
                    for (const [metric, value] of metrics) {
                        if (value === 0) continue;
                        await trx.rawQuery(
                            `INSERT INTO tenant_usage_daily (tenant_id, day, metric, value, created_at, updated_at)
                             SELECT :tenantId, :day, :metric, :value, now(), now()
                             WHERE EXISTS (SELECT 1 FROM tenants WHERE id = :tenantId)
                             ON CONFLICT (tenant_id, day, metric)
                             DO UPDATE SET value = tenant_usage_daily.value + EXCLUDED.value, updated_at = now()`,
                            { tenantId, day, metric, value },
                        );
                    }
                    if (bucket.lastAdminAt) {
                        await trx.rawQuery(
                            `UPDATE tenants SET last_admin_activity_at = GREATEST(COALESCE(last_admin_activity_at, :at), :at)
                             WHERE id = :tenantId`,
                            { tenantId, at: bucket.lastAdminAt.toISOString() },
                        );
                    }
                }
            });
        } catch (error) {
            for (const [tenantId, bucket] of drained) {
                const entry = this.bucket(tenantId);
                entry.total += bucket.total;
                entry.s5xx += bucket.s5xx;
                entry.admin += bucket.admin;
                entry.adminLogins += bucket.adminLogins;
                if (bucket.lastAdminAt && (!entry.lastAdminAt || entry.lastAdminAt < bucket.lastAdminAt)) {
                    entry.lastAdminAt = bucket.lastAdminAt;
                }
            }
            throw error;
        }
        return drained.size;
    }

    /** O(1), no allocation after a shop's first request in the window. */
    private recordTraffic(tenantId: number, status: number, durationMs: number, atMs: number): void {
        this.rollTrafficWindow(atMs);
        let entry = this.traffic.get(tenantId);
        if (!entry) {
            entry = { requests: 0, errors: 0, latencyMsSum: 0, slow: 0 };
            this.traffic.set(tenantId, entry);
        }
        entry.requests += 1;
        if (status >= 500) entry.errors += 1;
        entry.latencyMsSum += durationMs;
        if (durationMs >= SLOW_REQUEST_MS) entry.slow += 1;
    }

    private rollTrafficWindow(atMs: number): void {
        const window = Math.floor(atMs / TRAFFIC_WINDOW_MS);
        if (window <= this.trafficWindow) return;
        if (this.trafficWindow >= 0 && this.traffic.size > 0)
            this.closedTraffic.push({ window: this.trafficWindow, rows: this.traffic });
        if (this.closedTraffic.length > MAX_PENDING_WINDOWS) this.closedTraffic.shift();
        this.traffic = new Map();
        this.trafficWindow = window;
    }

    /**
     * Write every finished 5-minute window into `tenant_usage_samples` (one multi-row INSERT).
     * Additive rows, so each replica writes its own slice and readers `sum()`. The busiest
     * {@link TRAFFIC_TENANT_CAP} shops of a window keep their own row; the rest fold into
     * `tenant_id = 0`. On failure the windows are put back for the next minute's attempt.
     * `closeCurrent` (shutdown) also writes the still-open window — safe, since rows are additive.
     */
    async flushTraffic(nowMs: number = Date.now(), closeCurrent = false): Promise<number> {
        this.rollTrafficWindow(closeCurrent ? nowMs + TRAFFIC_WINDOW_MS : nowMs);
        if (this.closedTraffic.length === 0) return 0;
        const pending = this.closedTraffic;
        this.closedTraffic = [];
        const rows = pending.flatMap(({ window, rows: byTenant }) => trafficRows(window, byTenant));
        try {
            if (rows.length > 0) await db.connection("postgres_admin").table("tenant_usage_samples").multiInsert(rows);
        } catch (error) {
            this.closedTraffic = [...pending, ...this.closedTraffic].slice(-MAX_PENDING_WINDOWS);
            throw error;
        }
        return rows.length;
    }

    /** Drop everything buffered (tests only). */
    reset(): void {
        this.buckets = new Map();
        this.traffic = new Map();
        this.closedTraffic = [];
        this.trafficWindow = -1;
    }
}

function trafficRows(window: number, byTenant: Map<number, Traffic>) {
    const ts = new Date(window * TRAFFIC_WINDOW_MS);
    const ranked = [...byTenant.entries()].sort((a, b) => b[1].requests - a[1].requests);
    const kept = ranked.slice(0, TRAFFIC_TENANT_CAP);
    const rest = ranked.slice(TRAFFIC_TENANT_CAP);
    if (rest.length > 0) {
        const other: Traffic = { requests: 0, errors: 0, latencyMsSum: 0, slow: 0 };
        for (const [, t] of rest) {
            other.requests += t.requests;
            other.errors += t.errors;
            other.latencyMsSum += t.latencyMsSum;
            other.slow += t.slow;
        }
        kept.push([0, other]);
    }
    return kept.map(([tenantId, t]) => ({
        ts,
        tenant_id: tenantId,
        requests: t.requests,
        errors: t.errors,
        latency_ms_sum: Math.round(t.latencyMsSum * 10) / 10,
        slow: t.slow,
    }));
}

/** The process-wide collector the middleware, auth controllers and the flush preload share. */
export const tenantRequestStats = new TenantRequestStats();
