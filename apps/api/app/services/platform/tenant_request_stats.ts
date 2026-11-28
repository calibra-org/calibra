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
 * Limitation: failed queue jobs are not attributable per tenant (`queue_jobs` carries no tenant
 * id), so the health score's jobs signal reads `product_imports` / `product_exports` statuses
 * instead of the queue tables.
 */
export class TenantRequestStats {
    private buckets = new Map<number, Bucket>();

    private bucket(tenantId: number): Bucket {
        let entry = this.buckets.get(tenantId);
        if (!entry) {
            entry = emptyBucket();
            this.buckets.set(tenantId, entry);
        }
        return entry;
    }

    /** Count one served request. Admin requests (`/api/v1/admin/*`, status < 400) mark activity. */
    record(tenantId: number, status: number, path: string, at: Date = new Date()): void {
        const entry = this.bucket(tenantId);
        entry.total += 1;
        if (status >= 500) entry.s5xx += 1;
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

    /** Drop everything buffered (tests only). */
    reset(): void {
        this.buckets = new Map();
    }
}

/** The process-wide collector the middleware, auth controllers and the flush preload share. */
export const tenantRequestStats = new TenantRequestStats();
