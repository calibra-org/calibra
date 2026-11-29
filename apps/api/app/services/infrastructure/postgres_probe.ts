import db from "@adonisjs/lucid/services/db";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";

import { INFRA_THRESHOLDS } from "#services/infrastructure/thresholds";
import { redactSql } from "#services/infrastructure/redact_sql";

/**
 * Postgres introspection on the `postgres_admin` connection. Every read runs inside a short
 * transaction with `SET LOCAL statement_timeout = '2s'`, and every list is bounded by `LIMIT`, so a
 * sick database costs the console at most two seconds per probe, never a pile-up.
 *
 * Cost tiers (the caller memoises accordingly):
 *  - {@link readPgVitals} — catalog/stat views only (`pg_stat_activity`, `pg_stat_database`,
 *    `pg_locks`). Microseconds; safe every sampler tick.
 *  - {@link readDbSize} — `pg_database_size` stats every relation file; every 5 minutes.
 *  - {@link readPgTables} / {@link readPgVacuum} — per-relation size functions; every 15 minutes.
 *  - {@link readLongQueries} / {@link readTopStatements} — bounded lists for the Database tab.
 *
 * Seeing OTHER roles' query text in `pg_stat_activity` / `pg_stat_statements` needs
 * `pg_read_all_stats`; `db:bootstrap-roles` grants `pg_monitor` (which includes it) to the admin
 * role. Without it the text reads `<insufficient privilege>` and is shown as such. Query text is
 * always passed through {@link redactSql} before it leaves this module.
 */

async function withBudget<T>(fn: (trx: TransactionClientContract) => Promise<T>): Promise<T> {
    return db.connection("postgres_admin").transaction(async (trx) => {
        await trx.rawQuery("SET LOCAL statement_timeout = '2s'");
        await trx.rawQuery("SET LOCAL lock_timeout = '500ms'");
        return fn(trx);
    });
}

export interface PgVitals {
    version: string;
    max_connections: number;
    connections: { total: number; active: number; idle: number; idle_in_transaction: number; waiting: number };
    /** Buffer cache hit ratio since the stats reset (0–1), null before any read. */
    cache_hit_ratio: number | null;
    /** Commits + rollbacks since the stats reset (the sampler turns deltas into TPS). */
    xact_total: number;
    deadlocks: number;
    temp_bytes: number;
    stats_reset: string | null;
    locks_waiting: number;
    long_running: number;
}

/** Catalog-only vitals (see module doc). */
export async function readPgVitals(): Promise<PgVitals> {
    return withBudget(async (trx) => {
        const longSeconds = INFRA_THRESHOLDS.longQuerySeconds;
        const row = (
            await trx.rawQuery(
                `SELECT
                    current_setting('server_version') AS version,
                    current_setting('max_connections')::int AS max_connections,
                    a.total, a.active, a.idle, a.idle_in_transaction, a.waiting, a.long_running,
                    d.xact_commit + d.xact_rollback AS xact_total,
                    d.blks_hit, d.blks_read, d.deadlocks, d.temp_bytes, d.stats_reset,
                    (SELECT count(*) FROM pg_locks WHERE NOT granted)::int AS locks_waiting
                 FROM pg_stat_database d
                 CROSS JOIN LATERAL (
                    SELECT
                        count(*)::int AS total,
                        count(*) FILTER (WHERE state = 'active')::int AS active,
                        count(*) FILTER (WHERE state = 'idle')::int AS idle,
                        count(*) FILTER (WHERE state LIKE 'idle in transaction%')::int AS idle_in_transaction,
                        count(*) FILTER (WHERE wait_event_type = 'Lock')::int AS waiting,
                        count(*) FILTER (
                            WHERE state <> 'idle' AND pid <> pg_backend_pid()
                              AND query_start < now() - make_interval(secs => ?)
                        )::int AS long_running
                    FROM pg_stat_activity
                    WHERE backend_type = 'client backend'
                 ) a
                 WHERE d.datname = current_database()`,
                [longSeconds],
            )
        ).rows[0];
        const hit = Number(row.blks_hit);
        const read = Number(row.blks_read);
        return {
            version: String(row.version),
            max_connections: Number(row.max_connections),
            connections: {
                total: Number(row.total),
                active: Number(row.active),
                idle: Number(row.idle),
                idle_in_transaction: Number(row.idle_in_transaction),
                waiting: Number(row.waiting),
            },
            cache_hit_ratio: hit + read > 0 ? hit / (hit + read) : null,
            xact_total: Number(row.xact_total),
            deadlocks: Number(row.deadlocks),
            temp_bytes: Number(row.temp_bytes),
            stats_reset: row.stats_reset ? new Date(row.stats_reset).toISOString() : null,
            locks_waiting: Number(row.locks_waiting),
            long_running: Number(row.long_running),
        };
    });
}

/** `pg_database_size(current_database())` in bytes. */
export async function readDbSize(): Promise<number> {
    return withBudget(async (trx) => {
        const row = (await trx.rawQuery(`SELECT pg_database_size(current_database())::bigint AS bytes`)).rows[0];
        return Number(row.bytes);
    });
}

export interface PgTable {
    name: string;
    total_bytes: number;
    table_bytes: number;
    index_bytes: number;
    toast_bytes: number;
    row_estimate: number;
}

/** The 15 largest relations by total size (heap + indexes + TOAST). */
export async function readPgTables(limit = 15): Promise<PgTable[]> {
    return withBudget(async (trx) => {
        const rows = (
            await trx.rawQuery(
                `SELECT n.nspname, c.relname,
                        pg_total_relation_size(c.oid)::bigint AS total,
                        pg_relation_size(c.oid)::bigint AS heap,
                        pg_indexes_size(c.oid)::bigint AS idx,
                        COALESCE(pg_total_relation_size(NULLIF(c.reltoastrelid, 0)), 0)::bigint AS toast,
                        GREATEST(c.reltuples, 0)::bigint AS est
                 FROM pg_class c
                 JOIN pg_namespace n ON n.oid = c.relnamespace
                 WHERE c.relkind IN ('r', 'p', 'm')
                   AND n.nspname NOT IN ('pg_catalog', 'information_schema')
                   AND n.nspname NOT LIKE 'pg_toast%'
                 ORDER BY pg_total_relation_size(c.oid) DESC
                 LIMIT ?`,
                [limit],
            )
        ).rows as Array<Record<string, string>>;
        return rows.map((r) => ({
            name: r.nspname === "public" ? r.relname : `${r.nspname}.${r.relname}`,
            total_bytes: Number(r.total),
            table_bytes: Number(r.heap),
            index_bytes: Number(r.idx),
            toast_bytes: Number(r.toast),
            row_estimate: Number(r.est),
        }));
    });
}

export interface PgVacuumRow {
    name: string;
    live_tuples: number;
    dead_tuples: number;
    dead_ratio: number;
    last_autovacuum: string | null;
    last_autoanalyze: string | null;
}

/** Tables carrying the most dead tuples, with their last autovacuum / autoanalyze. */
export async function readPgVacuum(limit = 10): Promise<PgVacuumRow[]> {
    return withBudget(async (trx) => {
        const rows = (
            await trx.rawQuery(
                `SELECT relname, n_live_tup, n_dead_tup, last_autovacuum, last_autoanalyze
                 FROM pg_stat_user_tables
                 ORDER BY n_dead_tup DESC, n_live_tup DESC
                 LIMIT ?`,
                [limit],
            )
        ).rows as Array<Record<string, any>>;
        return rows.map((r) => {
            const live = Number(r.n_live_tup);
            const dead = Number(r.n_dead_tup);
            return {
                name: String(r.relname),
                live_tuples: live,
                dead_tuples: dead,
                dead_ratio: live + dead > 0 ? dead / (live + dead) : 0,
                last_autovacuum: r.last_autovacuum ? new Date(r.last_autovacuum).toISOString() : null,
                last_autoanalyze: r.last_autoanalyze ? new Date(r.last_autoanalyze).toISOString() : null,
            };
        });
    });
}

export interface PgLongQuery {
    pid: number;
    duration_seconds: number;
    state: string;
    wait_event: string | null;
    application: string | null;
    query: string;
}

/** Statements running longer than the threshold, longest first, literals redacted. */
export async function readLongQueries(limit = 20): Promise<PgLongQuery[]> {
    return withBudget(async (trx) => {
        const rows = (
            await trx.rawQuery(
                `SELECT pid, EXTRACT(EPOCH FROM now() - query_start)::float AS secs, state,
                        wait_event_type, wait_event, application_name, query
                 FROM pg_stat_activity
                 WHERE backend_type = 'client backend' AND state <> 'idle' AND pid <> pg_backend_pid()
                   AND query_start < now() - make_interval(secs => ?)
                 ORDER BY query_start ASC
                 LIMIT ?`,
                [INFRA_THRESHOLDS.longQuerySeconds, limit],
            )
        ).rows as Array<Record<string, any>>;
        return rows.map((r) => ({
            pid: Number(r.pid),
            duration_seconds: Math.round(Number(r.secs)),
            state: String(r.state ?? "unknown"),
            wait_event: r.wait_event ? `${r.wait_event_type}:${r.wait_event}` : null,
            application: r.application_name ? String(r.application_name).slice(0, 64) : null,
            query: redactSql(r.query),
        }));
    });
}

export interface PgStatement {
    calls: number;
    total_ms: number;
    mean_ms: number;
    rows: number;
    query: string;
}

export type PgStatementsResult = { status: "ok"; rows: PgStatement[] } | { status: "not_installed" | "not_loaded" | "error" };

/**
 * Top statements by total time from `pg_stat_statements`, when the extension is installed in this
 * database AND preloaded (`shared_preload_libraries`). Either missing → a status, never an error.
 */
export async function readTopStatements(limit = 10): Promise<PgStatementsResult> {
    try {
        return await withBudget(async (trx) => {
            const ext = (await trx.rawQuery(`SELECT 1 FROM pg_extension WHERE extname = 'pg_stat_statements'`)).rows;
            if (ext.length === 0) return { status: "not_installed" as const };
            await trx.rawQuery("SAVEPOINT pss");
            try {
                const rows = (
                    await trx.rawQuery(
                        `SELECT calls, total_exec_time, mean_exec_time, rows, query
                         FROM pg_stat_statements
                         WHERE dbid = (SELECT oid FROM pg_database WHERE datname = current_database())
                         ORDER BY total_exec_time DESC
                         LIMIT ?`,
                        [limit],
                    )
                ).rows as Array<Record<string, any>>;
                return {
                    status: "ok" as const,
                    rows: rows.map((r) => ({
                        calls: Number(r.calls),
                        total_ms: Math.round(Number(r.total_exec_time)),
                        mean_ms: Math.round(Number(r.mean_exec_time) * 100) / 100,
                        rows: Number(r.rows),
                        query: redactSql(r.query),
                    })),
                };
            } catch {
                await trx.rawQuery("ROLLBACK TO SAVEPOINT pss");
                return { status: "not_loaded" as const };
            }
        });
    } catch {
        return { status: "error" };
    }
}
