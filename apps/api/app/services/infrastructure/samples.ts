import db from "@adonisjs/lucid/services/db";
import type { QueryClientContract } from "@adonisjs/lucid/types/database";

/**
 * Read/write access to `infra_samples` (the console's compact time series). Every write is one
 * multi-row INSERT; every read is a `key = ANY(?) AND ts >= ?` range on the `(key, ts)` index,
 * bucketed server-side with `date_bin` so a 7-day chart ships ~84 points per series, not 10,080.
 */

export interface SampleRow {
    key: string;
    value: number;
    labels?: Record<string, string> | null;
}

/** Days of raw samples kept by {@link purgeSamples}. */
export const SAMPLE_RETENTION_DAYS = 7;

export type InfraRange = "1h" | "24h" | "7d";

/** Window length and bucket width per range (≤ 96 points per series). */
export const RANGES: Record<InfraRange, { seconds: number; step: number }> = {
    "1h": { seconds: 3600, step: 60 },
    "24h": { seconds: 86_400, step: 900 },
    "7d": { seconds: 7 * 86_400, step: 7200 },
};

function admin(): QueryClientContract {
    return db.connection("postgres_admin");
}

/** Insert a batch of samples stamped `ts` (one statement). Non-finite values are dropped. */
export async function writeSamples(rows: SampleRow[], ts = new Date(), client: QueryClientContract = admin()): Promise<number> {
    const clean = rows.filter((r) => Number.isFinite(r.value));
    if (clean.length === 0) return 0;
    await client.table("infra_samples").multiInsert(
        clean.map((r) => ({
            ts,
            key: r.key,
            value: r.value,
            labels: r.labels ? JSON.stringify(r.labels) : null,
        })),
    );
    return clean.length;
}

/** Delete samples older than the retention window; returns the deleted row count. */
export async function purgeSamples(days = SAMPLE_RETENTION_DAYS): Promise<number> {
    const result = await admin().rawQuery(`DELETE FROM infra_samples WHERE ts < now() - make_interval(days => ?)`, [days]);
    return Number(result.rowCount ?? 0);
}

export interface SeriesPoint {
    t: string;
    v: number;
}

export interface Series {
    key: string;
    labels: Record<string, string> | null;
    points: SeriesPoint[];
}

/** Bucketed averages for `keys` over `range`, one series per (key, labels). */
export async function readSeries(keys: string[], range: InfraRange): Promise<Series[]> {
    if (keys.length === 0) return [];
    const { seconds, step } = RANGES[range];
    const rows = (
        await admin().rawQuery(
            `SELECT key, labels,
                    date_bin(make_interval(secs => ?), ts, TIMESTAMPTZ '2000-01-01') AS bucket,
                    avg(value) AS v
             FROM infra_samples
             WHERE key = ANY(?) AND ts >= now() - make_interval(secs => ?)
             GROUP BY key, labels, bucket
             ORDER BY key, bucket`,
            [step, keys, seconds],
        )
    ).rows as Array<{ key: string; labels: Record<string, string> | null; bucket: Date; v: string | number }>;

    const byId = new Map<string, Series>();
    for (const row of rows) {
        const id = `${row.key}|${row.labels ? JSON.stringify(row.labels) : ""}`;
        let series = byId.get(id);
        if (!series) {
            series = { key: row.key, labels: row.labels, points: [] };
            byId.set(id, series);
        }
        series.points.push({ t: new Date(row.bucket).toISOString(), v: Number(row.v) });
    }
    return [...byId.values()];
}

/** Newest sample timestamp per value of `labelKey` for `key` within `withinSeconds`. */
export async function latestByLabel(
    key: string,
    labelKey: string,
    withinSeconds: number,
): Promise<Array<{ label: string; ts: string; value: number; labels: Record<string, string> | null }>> {
    const rows = (
        await admin().rawQuery(
            `SELECT DISTINCT ON (label) label, labels, ts, value
             FROM (
                SELECT labels->>(?::text) AS label, labels, ts, value
                FROM infra_samples
                WHERE key = ? AND ts >= now() - make_interval(secs => ?)
             ) s
             ORDER BY label, ts DESC`,
            [labelKey, key, withinSeconds],
        )
    ).rows as Array<{ label: string | null; labels: Record<string, string> | null; ts: Date; value: number }>;
    return rows.map((r) => ({
        label: r.label ?? "unknown",
        ts: new Date(r.ts).toISOString(),
        value: Number(r.value),
        labels: r.labels,
    }));
}

/**
 * Record the end of a cron (busybox `scheduler`) command run — `cart:purge`,
 * `payments:reconcile`. Best effort: a failure to record never fails the command.
 */
export async function recordCronRun(job: string, startedAtMs: number, ok: boolean): Promise<void> {
    try {
        await writeSamples([{ key: "cron.run", value: Date.now() - startedAtMs, labels: { job, ok: ok ? "1" : "0" } }]);
    } catch {
        return;
    }
}
