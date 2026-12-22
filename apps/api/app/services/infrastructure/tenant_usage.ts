import db from "@adonisjs/lucid/services/db";
import type { QueryClientContract, TransactionClientContract } from "@adonisjs/lucid/types/database";

import { memo } from "#services/infrastructure/memo";
import { RANGES, type InfraRange, type Series } from "#services/infrastructure/samples";
import { readMediaTotals } from "#services/infrastructure/storage_probe";
import { band, type InfraLevel, levelFor, seriesBands, type SeriesBand, worstLevel } from "#services/infrastructure/thresholds";
import { ORDER_LISTED_SQL } from "#services/orders/listed_orders";
import { notSampleOrderSql, notSampleRecordSql } from "#services/samples/sample_kinds";

/**
 * Per-shop resource attribution for the console ("Shops by resource usage" on Infrastructure, and
 * the shop detail Usage tab). Everything is read on `postgres_admin` (BYPASSRLS) across tenants.
 *
 * **Two cadences, one table** (`tenant_usage_samples`, see its migration):
 *  - traffic — requests, 5xx, latency sum, slow requests — arrives every 5 minutes from every api
 *    replica (`TenantRequestStats.flushTraffic`); readers `sum()` rows.
 *  - usage — the grouped counts below — is computed by the single sampler once an hour
 *    ({@link readTenantUsage}, ~10 grouped statements under a 5s `statement_timeout` each).
 *
 * **DB bytes are an estimate, and say so.** Postgres can't size one tenant's rows cheaply. We take
 * the {@link DB_SIZE_TABLES} largest tables that carry `tenant_id` (catalog sizes, heap + index +
 * TOAST) and split each table's size by its row-count share per tenant. That is exact for evenly
 * sized rows and close enough to rank shops and spot growth; the method and the table list ship
 * with every response.
 */

/** How many of the largest tenant-scoped tables the DB-size estimate covers. */
export const DB_SIZE_TABLES = 8;
/** Below this many requests in the window a shop's error rate is too noisy to grade. */
export const MIN_REQUESTS_FOR_RATE = 20;
/** Window the "last 24 hours" counts (messages, jobs, payments) cover, in hours. */
const RECENT_HOURS = 24;

export interface TenantUsage {
    db_bytes: number;
    media_bytes: number;
    media_objects: number;
    orders: number;
    products: number;
    customers: number;
    jobs: number;
    sms: number;
    emails: number;
    payments: number;
    payment_amount: number;
}

export interface UsageSnapshot {
    sampled_at: string;
    tables: string[];
    tenants: Map<number, TenantUsage>;
}

function empty(): TenantUsage {
    return {
        db_bytes: 0,
        media_bytes: 0,
        media_objects: 0,
        orders: 0,
        products: 0,
        customers: 0,
        jobs: 0,
        sms: 0,
        emails: 0,
        payments: 0,
        payment_amount: 0,
    };
}

/** Quote a catalog identifier (table names come from `pg_class`, never from input). */
function ident(name: string): string {
    return `"${name.replace(/"/g, '""')}"`;
}

async function grouped(
    trx: TransactionClientContract,
    sql: string,
    bindings: number[] = [],
): Promise<Array<{ tenant_id: number; a: number; b: number }>> {
    const rows = (await trx.rawQuery(sql, bindings)).rows as Array<Record<string, unknown>>;
    return rows.map((r) => ({ tenant_id: Number(r.tenant_id), a: Number(r.a ?? 0), b: Number(r.b ?? 0) }));
}

/** The {@link DB_SIZE_TABLES} largest tables carrying `tenant_id` (catalog sizes only). */
async function largestTenantTables(client: QueryClientContract): Promise<Array<{ relname: string; bytes: string }>> {
    return (
        await client.rawQuery(
            `SELECT c.relname, pg_total_relation_size(c.oid)::bigint AS bytes
             FROM pg_class c
             JOIN pg_namespace n ON n.oid = c.relnamespace
             JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped
             WHERE n.nspname = 'public' AND c.relkind = 'r'
               AND c.relname NOT IN ('tenant_usage_samples', 'tenant_usage_daily')
             ORDER BY 2 DESC
             LIMIT ?`,
            [DB_SIZE_TABLES],
        )
    ).rows as Array<{ relname: string; bytes: string }>;
}

/**
 * The hourly usage read (see module doc). Each statement is a single grouped aggregate; a failing
 * one (timeout on a huge table) leaves its column at 0 for that hour instead of failing the rest.
 */
export async function readTenantUsage(): Promise<UsageSnapshot> {
    const tenants = new Map<number, TenantUsage>();
    const of = (id: number) => {
        let row = tenants.get(id);
        if (!row) {
            row = empty();
            tenants.set(id, row);
        }
        return row;
    };
    let tables: string[] = [];

    await db.connection("postgres_admin").transaction(async (trx) => {
        await trx.rawQuery("SET LOCAL statement_timeout = '5s'");
        await trx.rawQuery("SET LOCAL lock_timeout = '500ms'");
        const attempt = async (fn: () => Promise<void>) => {
            await trx.rawQuery("SAVEPOINT usage_step");
            try {
                await fn();
                await trx.rawQuery("RELEASE SAVEPOINT usage_step");
            } catch {
                await trx.rawQuery("ROLLBACK TO SAVEPOINT usage_step");
            }
        };

        const largest = await largestTenantTables(trx);
        tables = largest.map((t) => t.relname);
        for (const table of largest) {
            await attempt(async () => {
                const counts = await grouped(
                    trx,
                    `SELECT tenant_id, count(*)::bigint AS a FROM ${ident(table.relname)} GROUP BY tenant_id`,
                );
                const total = counts.reduce((sum, r) => sum + r.a, 0);
                if (total === 0) return;
                const bytes = Number(table.bytes);
                for (const r of counts) of(r.tenant_id).db_bytes += Math.round((bytes * r.a) / total);
            });
        }

        await attempt(async () => {
            for (const r of await grouped(
                trx,
                `SELECT tenant_id, count(*)::bigint AS a FROM orders WHERE deleted_at IS NULL AND ${ORDER_LISTED_SQL} AND ${notSampleOrderSql()} GROUP BY tenant_id`,
            ))
                of(r.tenant_id).orders = r.a;
        });
        await attempt(async () => {
            for (const r of await grouped(
                trx,
                `SELECT tenant_id, count(*)::bigint AS a FROM products WHERE deleted_at IS NULL AND ${notSampleRecordSql("product", "products")} GROUP BY tenant_id`,
            ))
                of(r.tenant_id).products = r.a;
        });
        await attempt(async () => {
            for (const r of await grouped(
                trx,
                `SELECT tenant_id, count(*)::bigint AS a FROM users WHERE role = 'customer' AND deleted_at IS NULL GROUP BY tenant_id`,
            ))
                of(r.tenant_id).customers = r.a;
        });
        await attempt(async () => {
            for (const r of await grouped(
                trx,
                `SELECT tenant_id,
                        count(*) FILTER (WHERE channel = 'sms')::bigint AS a,
                        count(*) FILTER (WHERE channel = 'email')::bigint AS b
                 FROM message_deliveries
                 WHERE status IN ('sent', 'delivered') AND created_at >= now() - make_interval(hours => ?)
                 GROUP BY tenant_id`,
                [RECENT_HOURS],
            )) {
                of(r.tenant_id).sms = r.a;
                of(r.tenant_id).emails = r.b;
            }
        });
        await attempt(async () => {
            for (const r of await grouped(
                trx,
                `SELECT tenant_id, sum(n)::bigint AS a FROM (
                    SELECT tenant_id, count(*) AS n FROM message_deliveries
                     WHERE created_at >= now() - make_interval(hours => ?) GROUP BY tenant_id
                    UNION ALL
                    SELECT tenant_id, count(*) FROM product_imports
                     WHERE created_at >= now() - make_interval(hours => ?) GROUP BY tenant_id
                    UNION ALL
                    SELECT tenant_id, count(*) FROM product_exports
                     WHERE created_at >= now() - make_interval(hours => ?) GROUP BY tenant_id
                 ) j GROUP BY tenant_id`,
                [RECENT_HOURS, RECENT_HOURS, RECENT_HOURS],
            ))
                of(r.tenant_id).jobs = r.a;
        });
        await attempt(async () => {
            for (const r of await grouped(
                trx,
                `SELECT tenant_id, count(*)::bigint AS a, COALESCE(sum(amount_minor), 0)::bigint AS b
                 FROM payment_attempts
                 WHERE status = 'verified' AND verified_at >= now() - make_interval(hours => ?)
                 GROUP BY tenant_id`,
                [RECENT_HOURS],
            )) {
                of(r.tenant_id).payments = r.a;
                of(r.tenant_id).payment_amount = r.b;
            }
        });
    });

    const media = await readMediaTotals(Number.MAX_SAFE_INTEGER).catch(() => null);
    for (const t of media?.tenants ?? []) {
        of(t.tenant_id).media_bytes = t.bytes;
        of(t.tenant_id).media_objects = t.objects;
    }
    return { sampled_at: new Date().toISOString(), tables, tenants };
}

/** Persist one usage snapshot as one multi-row INSERT (the sampler's hourly step). */
export async function writeUsageSnapshot(snapshot: UsageSnapshot, client: QueryClientContract = admin()): Promise<number> {
    const ts = new Date(snapshot.sampled_at);
    const rows = [...snapshot.tenants.entries()].map(([tenantId, u]) => ({ ts, tenant_id: tenantId, ...u }));
    if (rows.length === 0) return 0;
    await client.table("tenant_usage_samples").multiInsert(rows);
    return rows.length;
}

function admin(): QueryClientContract {
    return db.connection("postgres_admin");
}

/** Delete per-shop samples older than the retention window; returns the deleted row count. */
export async function purgeTenantSamples(days: number): Promise<number> {
    const result = await admin().rawQuery(`DELETE FROM tenant_usage_samples WHERE ts < now() - make_interval(days => ?)`, [days]);
    return Number(result.rowCount ?? 0);
}

/* ------------------------------------------------------------------ reads */

/** Spark buckets per range for the fleet table (≤ 28 points per shop). */
const SPARK_STEP: Record<InfraRange, number> = { "1h": 300, "24h": 3600, "7d": 6 * 3600 };

export interface TenantUsageRow extends TenantUsage {
    tenant_id: number;
    slug: string;
    name: string;
    status: string;
    requests: number;
    errors: number;
    error_rate: number | null;
    avg_latency_ms: number | null;
    slow: number;
    level: InfraLevel;
    spark: number[];
}

/** Newest stored usage row per shop within the last 3 hours (one index-friendly DISTINCT ON). */
async function latestUsage(): Promise<{ sampled_at: string | null; byTenant: Map<number, TenantUsage> }> {
    const rows = (
        await admin().rawQuery(
            `SELECT DISTINCT ON (tenant_id) *
             FROM tenant_usage_samples
             WHERE db_bytes IS NOT NULL AND ts >= now() - interval '3 hours'
             ORDER BY tenant_id, ts DESC`,
        )
    ).rows as Array<Record<string, unknown>>;
    const byTenant = new Map<number, TenantUsage>();
    let newest: Date | null = null;
    for (const r of rows) {
        const ts = new Date(r.ts as string);
        if (!newest || ts > newest) newest = ts;
        const u = empty();
        for (const key of Object.keys(u) as Array<keyof TenantUsage>) u[key] = Number(r[key] ?? 0);
        byTenant.set(Number(r.tenant_id), u);
    }
    return { sampled_at: newest ? newest.toISOString() : null, byTenant };
}

/**
 * The newest usage per shop: stored rows when the sampler has written one in the last 3 hours,
 * else a live read memoised for 15 minutes (fresh installs, `INFRA_SAMPLER=false`).
 */
async function currentUsage(): Promise<{ sampled_at: string | null; tables: string[]; byTenant: Map<number, TenantUsage> }> {
    const stored = await latestUsage();
    if (stored.byTenant.size > 0) {
        const tables = await memo("infra:tenant-usage:tables", 15 * 60_000, () => largestTenantTables(admin())).catch(() => []);
        return { ...stored, tables: tables.map((t) => t.relname) };
    }
    const live = await memo("infra:tenant-usage:live", 15 * 60_000, readTenantUsage).catch(() => null);
    return { sampled_at: live?.sampled_at ?? null, tables: live?.tables ?? [], byTenant: live?.tenants ?? new Map() };
}

function gradeTraffic(
    requests: number,
    errors: number,
    latencySum: number,
): {
    error_rate: number | null;
    avg_latency_ms: number | null;
    level: InfraLevel;
} {
    const errorRate = requests >= MIN_REQUESTS_FOR_RATE ? errors / requests : null;
    const avgLatency = requests > 0 ? latencySum / requests : null;
    const level = worstLevel([
        levelFor(errorRate, band("errorRate")),
        requests >= MIN_REQUESTS_FOR_RATE ? levelFor(avgLatency, band("shopLatencyMs")) : "unknown",
    ]);
    return { error_rate: errorRate, avg_latency_ms: avgLatency === null ? null : Math.round(avgLatency), level };
}

/** Fleet table: every live shop with traffic over `range`, newest usage and a request sparkline. */
export function tenantsUsage(range: InfraRange) {
    return memo(`infra:tenants:${range}`, range === "1h" ? 30_000 : 60_000, async () => {
        const { seconds } = RANGES[range];
        const step = SPARK_STEP[range];
        const [shops, traffic, sparks, usage] = await Promise.all([
            admin().rawQuery(`SELECT id, slug, name, status FROM tenants WHERE deleted_at IS NULL ORDER BY id`),
            admin().rawQuery(
                `SELECT tenant_id, sum(requests)::bigint AS requests, sum(errors)::bigint AS errors,
                        sum(latency_ms_sum) AS latency, sum(slow)::bigint AS slow
                 FROM tenant_usage_samples
                 WHERE requests IS NOT NULL AND ts >= now() - make_interval(secs => ?)
                 GROUP BY tenant_id`,
                [seconds],
            ),
            admin().rawQuery(
                `SELECT tenant_id, date_bin(make_interval(secs => ?), ts, TIMESTAMPTZ '2000-01-01') AS bucket,
                        sum(requests)::bigint AS requests
                 FROM tenant_usage_samples
                 WHERE requests IS NOT NULL AND ts >= now() - make_interval(secs => ?)
                 GROUP BY tenant_id, bucket`,
                [step, seconds],
            ),
            currentUsage(),
        ]);

        const trafficBy = new Map<number, { requests: number; errors: number; latency: number; slow: number }>();
        for (const r of traffic.rows as Array<Record<string, string>>) {
            trafficBy.set(Number(r.tenant_id), {
                requests: Number(r.requests),
                errors: Number(r.errors),
                latency: Number(r.latency ?? 0),
                slow: Number(r.slow),
            });
        }
        /** Dense spark grid (oldest → newest), zero-filled so every shop's line spans the same window. */
        const slots = Math.ceil(seconds / step);
        const firstBucket = Math.floor((Date.now() / 1000 - seconds) / step) * step;
        const sparkBy = new Map<number, number[]>();
        for (const r of sparks.rows as Array<{ tenant_id: string; bucket: Date; requests: string }>) {
            const id = Number(r.tenant_id);
            const index = Math.floor((new Date(r.bucket).getTime() / 1000 - firstBucket) / step);
            if (index < 0 || index > slots) continue;
            const line = sparkBy.get(id) ?? Array.from({ length: slots + 1 }, () => 0);
            line[index] += Number(r.requests);
            sparkBy.set(id, line);
        }

        const items: TenantUsageRow[] = (shops.rows as Array<Record<string, string>>).map((s) => {
            const id = Number(s.id);
            const t = trafficBy.get(id) ?? { requests: 0, errors: 0, latency: 0, slow: 0 };
            return {
                tenant_id: id,
                slug: s.slug,
                name: s.name,
                status: s.status,
                ...(usage.byTenant.get(id) ?? empty()),
                requests: t.requests,
                errors: t.errors,
                slow: t.slow,
                ...gradeTraffic(t.requests, t.errors, t.latency),
                spark: sparkBy.get(id) ?? Array.from({ length: slots + 1 }, () => 0),
            };
        });
        const other = trafficBy.get(0);
        return {
            range,
            generated_at: new Date().toISOString(),
            usage_sampled_at: usage.sampled_at,
            method: {
                db_tables: usage.tables,
                traffic_window_minutes: 5,
                recent_hours: RECENT_HOURS,
                min_requests_for_rate: MIN_REQUESTS_FOR_RATE,
            },
            other_requests: other?.requests ?? 0,
            items,
            thresholds: seriesBands(["tenant.error_rate", "tenant.latency_ms"]),
        };
    });
}

const TRAFFIC_KEYS = ["tenant.requests", "tenant.error_rate", "tenant.latency_ms", "tenant.slow"] as const;
const USAGE_KEYS = [
    "db_bytes",
    "media_bytes",
    "orders",
    "products",
    "customers",
    "jobs",
    "sms",
    "emails",
    "payments",
] as const satisfies ReadonlyArray<keyof TenantUsage>;

/** Shop detail → Usage: that shop's current figures plus every series over `range`. */
export function tenantUsageDetail(tenantId: number, range: InfraRange) {
    return memo(`infra:tenant:${tenantId}:${range}`, range === "1h" ? 15_000 : 60_000, async () => {
        const { seconds, step: baseStep } = RANGES[range];
        /** Traffic rows are 5-minute windows, so a bucket is never narrower than that. */
        const step = Math.max(baseStep, 300);
        const usageStep = Math.max(baseStep, 3600);
        const [traffic, usage, fleet] = await Promise.all([
            admin().rawQuery(
                `SELECT date_bin(make_interval(secs => ?), ts, TIMESTAMPTZ '2000-01-01') AS bucket,
                        sum(requests)::bigint AS requests, sum(errors)::bigint AS errors,
                        sum(latency_ms_sum) AS latency, sum(slow)::bigint AS slow
                 FROM tenant_usage_samples
                 WHERE tenant_id = ? AND requests IS NOT NULL AND ts >= now() - make_interval(secs => ?)
                 GROUP BY bucket ORDER BY bucket`,
                [step, tenantId, seconds],
            ),
            admin().rawQuery(
                `SELECT date_bin(make_interval(secs => ?), ts, TIMESTAMPTZ '2000-01-01') AS bucket,
                        ${USAGE_KEYS.map((k) => `avg(${k}) AS ${k}`).join(", ")}
                 FROM tenant_usage_samples
                 WHERE tenant_id = ? AND db_bytes IS NOT NULL AND ts >= now() - make_interval(secs => ?)
                 GROUP BY bucket ORDER BY bucket`,
                [usageStep, tenantId, seconds],
            ),
            tenantsUsage(range),
        ]);

        const series: Series[] = TRAFFIC_KEYS.map((key) => ({ key, labels: null, points: [] }));
        const perMinute = step / 60;
        for (const r of traffic.rows as Array<Record<string, string | Date>>) {
            const t = new Date(r.bucket).toISOString();
            const requests = Number(r.requests);
            series[0].points.push({ t, v: requests / perMinute });
            if (requests >= MIN_REQUESTS_FOR_RATE) series[1].points.push({ t, v: Number(r.errors) / requests });
            if (requests > 0) series[2].points.push({ t, v: Number(r.latency ?? 0) / requests });
            series[3].points.push({ t, v: Number(r.slow) });
        }
        for (const key of USAGE_KEYS) {
            series.push({
                key: `tenant.${key}`,
                labels: null,
                points: (usage.rows as Array<Record<string, string | Date>>).map((r) => ({
                    t: new Date(r.bucket).toISOString(),
                    v: Number(r[key] ?? 0),
                })),
            });
        }
        const current = fleet.items.find((i) => i.tenant_id === tenantId) ?? null;
        return {
            tenant_id: tenantId,
            range,
            generated_at: new Date().toISOString(),
            usage_sampled_at: fleet.usage_sampled_at,
            method: fleet.method,
            current,
            fleet: fleetTotals(fleet.items),
            series,
            thresholds: seriesBands(["tenant.error_rate", "tenant.latency_ms"]) satisfies SeriesBand[],
        };
    });
}

/** Fleet sums the Usage tab divides by to show "share of the platform". */
function fleetTotals(items: TenantUsageRow[]) {
    return {
        shops: items.length,
        db_bytes: items.reduce((s, i) => s + i.db_bytes, 0),
        media_bytes: items.reduce((s, i) => s + i.media_bytes, 0),
        requests: items.reduce((s, i) => s + i.requests, 0),
    };
}
