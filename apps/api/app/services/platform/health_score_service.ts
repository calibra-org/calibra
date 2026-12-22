import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";

import { ORDER_LISTED_O_SQL } from "#services/orders/listed_orders";
import { toIsoDate } from "#services/platform/billing_dates";
import {
    combine,
    HEALTH_BANDS,
    HEALTH_VERSION,
    type HealthResult,
    type LimitKey,
    scoreActivity,
    scoreDomains,
    scoreErrors,
    scoreLimits,
} from "#services/platform/health_score";
import { notSampleOrderSql, notSampleRecordSql } from "#services/samples/sample_kinds";

/** Ops calendar zone — snapshot days and "this month" are Tehran days. */
const OPS_TZ = "Asia/Tehran";
const BATCH_SIZE = 50;
const RETENTION_DAYS = 180;
const HISTORY_DAYS = 30;

function admin() {
    return db.connection("postgres_admin");
}

type Row = Record<string, any>;

function num(value: unknown): number {
    return value === null || value === undefined ? 0 : Number(value);
}

function asDate(value: unknown): Date | null {
    if (value === null || value === undefined) return null;
    return value instanceof Date ? value : new Date(String(value));
}

function byTenant(rows: Row[]): Map<number, Row> {
    return new Map(rows.map((r) => [Number(r.tenant_id ?? r.id), r]));
}

/** Snapshot `signals` jsonb shape (versioned so weights can evolve). */
export interface HealthSnapshotPayload {
    version: number;
    signals: HealthResult["signals"];
    flags: string[];
}

/**
 * Health score orchestration (spec §7): gathers every signal's inputs for a batch of tenants in a
 * fixed number of grouped queries (no per-tenant SQL — the query count doesn't grow with the batch),
 * scores them with the pure functions in `health_score.ts`, and persists the result as today's
 * `tenant_health_snapshots` row (overwriting an earlier run the same day) plus the denormalized
 * `tenants.health_*` columns. `HealthComputeJob` runs {@link runAll} hourly; the console can force
 * one shop with `POST /tenants/:id/health/recompute`, and a domain recheck recomputes its shop.
 *
 * Inputs: custom `tenant_domains` (probe columns), `tenants.last_admin_activity_at`,
 * `tenant_usage_daily` (`orders`, `admin_logins`, `requests_total`, `requests_5xx`),
 * `product_imports` / `product_exports` statuses (failed queue jobs carry no tenant id, so these
 * stand in for "jobs"), and live plan-limit usage (products, orders this Tehran month,
 * media bytes).
 */
export class HealthScoreService {
    /** Number of SQL statements issued by the last {@link computeBatch} (asserted by the N+1 test). */
    lastQueryCount = 0;

    private async query(sql: string, bindings: Record<string, unknown>): Promise<Row[]> {
        this.lastQueryCount += 1;
        return (await admin().rawQuery(sql, bindings as never)).rows as Row[];
    }

    /** Score a batch of tenants without persisting. Unknown / deleted ids are simply absent. */
    async computeBatch(tenantIds: number[], now: Date = new Date()): Promise<Map<number, HealthResult>> {
        this.lastQueryCount = 0;
        const out = new Map<number, HealthResult>();
        if (tenantIds.length === 0) return out;
        const ids = tenantIds;
        const today = DateTime.fromJSDate(now).setZone(OPS_TZ).startOf("day");
        const day = (offset: number) => today.minus({ days: offset }).toISODate()!;
        const monthStart = today.startOf("month").toUTC().toISO()!;
        const weekAgo = DateTime.fromJSDate(now).minus({ days: 7 }).toUTC().toISO()!;

        const tenants = await this.query(
            `SELECT t.id, t.created_at, t.last_admin_activity_at, p.limits
             FROM tenants t JOIN plans p ON p.id = t.plan_id
             WHERE t.id = ANY(:ids) AND t.deleted_at IS NULL`,
            { ids },
        );
        const domains = await this.query(
            `SELECT tenant_id, domain, is_primary, dns_status, tls_status, created_at, cert_expires_at
             FROM tenant_domains WHERE tenant_id = ANY(:ids) AND kind = 'custom'`,
            { ids },
        );
        const usage = byTenant(
            await this.query(
                `SELECT tenant_id,
                        COALESCE(SUM(value) FILTER (WHERE metric = 'orders' AND day >= :d13), 0) AS orders_14d,
                        COALESCE(SUM(value) FILTER (WHERE metric = 'orders' AND day BETWEEN :d55 AND :d14), 0) AS orders_baseline,
                        COALESCE(SUM(value) FILTER (WHERE metric = 'admin_logins' AND day >= :d13), 0) AS logins_14d,
                        COALESCE(SUM(value) FILTER (WHERE metric = 'requests_total' AND day >= :d1), 0) AS requests,
                        COALESCE(SUM(value) FILTER (WHERE metric = 'requests_5xx' AND day >= :d1), 0) AS errors_5xx
                 FROM tenant_usage_daily
                 WHERE tenant_id = ANY(:ids) AND day BETWEEN :d55 AND :d0
                 GROUP BY tenant_id`,
                { ids, d0: day(0), d1: day(1), d13: day(13), d14: day(14), d55: day(55) },
            ),
        );
        const jobs = byTenant(
            await this.query(
                `SELECT tenant_id,
                        COUNT(*) FILTER (WHERE status = 'failed') AS failed,
                        COUNT(*) FILTER (WHERE status = 'completed_with_errors') AS partial
                 FROM (
                     SELECT tenant_id, status::text AS status FROM product_imports WHERE tenant_id = ANY(:ids) AND created_at >= :since
                     UNION ALL
                     SELECT tenant_id, status::text AS status FROM product_exports WHERE tenant_id = ANY(:ids) AND created_at >= :since
                 ) j
                 GROUP BY tenant_id`,
                { ids, since: weekAgo },
            ),
        );
        const used = byTenant(
            await this.query(
                `SELECT ids.id AS tenant_id,
                        (SELECT COUNT(*) FROM products p WHERE p.tenant_id = ids.id AND p.deleted_at IS NULL AND ${notSampleRecordSql("product", "p")}) AS products,
                        (SELECT COUNT(*) FROM orders o WHERE o.tenant_id = ids.id AND o.deleted_at IS NULL AND ${ORDER_LISTED_O_SQL} AND ${notSampleOrderSql("o")} AND o.created_at >= :monthStart) AS orders_month,
                        (SELECT COALESCE(SUM(m.size_bytes), 0) FROM media m WHERE m.tenant_id = ids.id AND ${notSampleRecordSql("media", "m")}) AS storage
                 FROM unnest(CAST(:ids AS bigint[])) AS ids(id)`,
                { ids, monthStart },
            ),
        );

        const domainsByTenant = new Map<number, Row[]>();
        for (const row of domains) {
            const list = domainsByTenant.get(Number(row.tenant_id)) ?? [];
            list.push(row);
            domainsByTenant.set(Number(row.tenant_id), list);
        }

        for (const tenant of tenants) {
            const id = Number(tenant.id);
            const u = usage.get(id);
            const j = jobs.get(id);
            const lim = used.get(id);
            const limitsUsed: Record<LimitKey, number> = {
                max_products: num(lim?.products),
                max_orders_per_month: num(lim?.orders_month),
                max_storage_bytes: num(lim?.storage),
            };
            const signals = [
                scoreDomains(
                    (domainsByTenant.get(id) ?? []).map((d) => ({
                        domain: String(d.domain),
                        isPrimary: Boolean(d.is_primary),
                        dnsStatus: String(d.dns_status),
                        tlsStatus: String(d.tls_status),
                        createdAt: asDate(d.created_at)!,
                        certExpiresAt: asDate(d.cert_expires_at),
                    })),
                    now,
                ),
                scoreActivity(
                    {
                        shopCreatedAt: asDate(tenant.created_at)!,
                        lastAdminActivityAt: asDate(tenant.last_admin_activity_at),
                        orders14d: num(u?.orders_14d),
                        ordersBaselineWindow: num(u?.orders_baseline),
                        adminLogins14d: num(u?.logins_14d),
                    },
                    now,
                ),
                scoreErrors({
                    requests: num(u?.requests),
                    errors5xx: num(u?.errors_5xx),
                    jobsFailed: num(j?.failed),
                    jobsPartial: num(j?.partial),
                }),
                scoreLimits((tenant.limits ?? {}) as Record<string, unknown>, limitsUsed),
            ];
            out.set(id, combine(signals));
        }
        return out;
    }

    /** Persist one result as today's snapshot + the tenant's denormalized columns. */
    async persist(tenantId: number, result: HealthResult, now: Date = new Date()): Promise<void> {
        const dayIso = DateTime.fromJSDate(now).setZone(OPS_TZ).toISODate()!;
        const payload: HealthSnapshotPayload = { version: HEALTH_VERSION, signals: result.signals, flags: result.flags };
        await admin().transaction(async (trx) => {
            await trx
                .table("tenant_health_snapshots")
                .insert({
                    tenant_id: tenantId,
                    day: dayIso,
                    score: result.score,
                    band: result.band,
                    signals: JSON.stringify(payload),
                    computed_at: now.toISOString(),
                })
                .onConflict(["tenant_id", "day"])
                .merge(["score", "band", "signals", "computed_at"]);
            await trx
                .from("tenants")
                .where("id", tenantId)
                .update({ health_score: result.score, health_band: result.band, health_computed_at: now.toISOString() });
        });
    }

    /** Compute + persist one tenant (recompute endpoint, domain recheck). Returns null when unknown. */
    async recompute(tenantId: number, now: Date = new Date()): Promise<HealthResult | null> {
        const result = (await this.computeBatch([tenantId], now)).get(tenantId) ?? null;
        if (result) await this.persist(tenantId, result, now);
        return result;
    }

    /**
     * Hourly sweep: every non-archived, non-deleted tenant in batches of {@link BATCH_SIZE}, then
     * prune snapshots older than {@link RETENTION_DAYS}. Idempotent (same-day overwrite).
     */
    async runAll(now: Date = new Date()): Promise<{ computed: number; pruned: number }> {
        const rows = await admin()
            .from("tenants")
            .whereNull("deleted_at")
            .whereNot("status", "archived")
            .select("id")
            .orderBy("id");
        const ids = rows.map((r) => Number(r.id));
        let computed = 0;
        for (let i = 0; i < ids.length; i += BATCH_SIZE) {
            const results = await this.computeBatch(ids.slice(i, i + BATCH_SIZE), now);
            for (const [tenantId, result] of results) {
                await this.persist(tenantId, result, now);
                computed += 1;
            }
        }
        const cutoff = DateTime.fromJSDate(now).setZone(OPS_TZ).minus({ days: RETENTION_DAYS }).toISODate()!;
        const pruned = await admin().from("tenant_health_snapshots").where("day", "<", cutoff).delete();
        return { computed, pruned: Number(Array.isArray(pruned) ? pruned[0] : pruned) || 0 };
    }

    /**
     * `PlatformTenantHealth` for one shop: today's (latest) snapshot plus 30 days of history. A shop
     * that has never been scored gets a live, unpersisted computation so the tab is never empty.
     */
    async present(tenantId: number, now: Date = new Date()) {
        const latest = await admin().from("tenant_health_snapshots").where("tenant_id", tenantId).orderBy("day", "desc").first();
        const since = DateTime.fromJSDate(now)
            .setZone(OPS_TZ)
            .minus({ days: HISTORY_DAYS - 1 })
            .toISODate()!;
        const history = await admin()
            .from("tenant_health_snapshots")
            .where("tenant_id", tenantId)
            .where("day", ">=", since)
            .orderBy("day", "asc")
            .select("day", "score", "band");
        /** The band cut-offs, so the console's history chart draws the same lines the band uses. */
        const threshold = { key: "health.score", direction: "below" as const, ...HEALTH_BANDS };
        const historyOut = history.map((h) => ({
            day: toIsoDate(h.day)!,
            score: h.score === null ? null : Number(h.score),
            band: h.band ?? "unknown",
        }));
        if (latest) {
            const payload = latest.signals as HealthSnapshotPayload;
            return {
                score: latest.score === null ? null : Number(latest.score),
                band: latest.band ?? "unknown",
                computed_at: asDate(latest.computed_at)!.toISOString(),
                signals: payload.signals ?? [],
                flags: payload.flags ?? [],
                history: historyOut,
                threshold,
            };
        }
        const live = (await this.computeBatch([tenantId], now)).get(tenantId);
        return {
            score: live?.score ?? null,
            band: live?.band ?? "unknown",
            computed_at: null,
            signals: live?.signals ?? [],
            flags: live?.flags ?? [],
            history: historyOut,
            threshold,
        };
    }
}
