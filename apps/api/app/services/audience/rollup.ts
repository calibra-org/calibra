import cache from "@adonisjs/cache/services/main";
import db from "@adonisjs/lucid/services/db";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";

import { CacheTags } from "#services/cache_keys";

/** Shops' calendar: Audience days are Tehran days, like the ops schedules. */
export const AUDIENCE_TZ = "Asia/Tehran";

/** Raw pageviews (`analytics_events`) are kept this long, then pruned. */
export const EVENTS_RETENTION_DAYS = 90;

/**
 * Sessions are kept 13 months (the visitor cookie's lifetime): they carry no IP, no UA string and
 * only a keyed visitor hash, and they make the window's exact unique-visitor count possible.
 */
export const SESSIONS_RETENTION_DAYS = 395;

/** Raw Web Vitals samples (`analytics_vitals`) are kept this long (owner decision: 30 days). */
export const VITALS_RETENTION_DAYS = 30;

/** Daily Web Vitals rollups (`analytics_vitals_daily`) are kept as long as sessions (13 months). */
export const VITALS_DAILY_RETENTION_DAYS = 395;

/**
 * Dimensions of `analytics_vitals_daily`: `total` (key `''`), `device`, `page_type`, `page` (the
 * normalized path) and `device_page_type` (`<device>:<page type>`).
 */
export const VITALS_DIMENSIONS = ["total", "device", "page_type", "page", "device_page_type"] as const;

/**
 * A path gets its own `page` rollup row only once this many distinct visitors measured it that day.
 * Paths come from the browser, so a single visitor cannot mint rollup keys with made-up paths; such
 * samples still count towards every other dimension (security review finding 5).
 */
export const VITALS_PAGE_MIN_VISITORS = 2;

/**
 * Every dimension the rollup writes, one `(dimension, key)` row per value per day. `total` (key
 * `''`) is the day's whole; `referrer` keys are `<category>:<name>`; `device_audience` keys are
 * `<device>:<guest|member>`. `page` rows come from raw pageviews; every other dimension describes
 * the visit (entry device, landing page, source, …).
 */
export const AUDIENCE_DIMENSIONS = [
    "total",
    "device",
    "os",
    "browser",
    "screen",
    "language",
    "source",
    "referrer",
    "landing",
    "visitor",
    "audience",
    "device_audience",
    "campaign",
    "page",
] as const;
export type AudienceDimension = (typeof AUDIENCE_DIMENSIONS)[number];

/** Today in the shops' calendar (`YYYY-MM-DD`). */
export function audienceToday(now: Date = new Date()): string {
    return DateTime.fromJSDate(now, { zone: AUDIENCE_TZ }).toISODate()!;
}

/**
 * Rebuild `analytics_daily` for an inclusive range of Tehran days, across every shop (or one with
 * `tenantId`). Runs on `postgres_admin` (BYPASSRLS) in one transaction: delete the range, then two
 * grouped `INSERT … SELECT`s — one over sessions (bucketed by the day a visit started) fanned out
 * to every dimension with a `LATERAL VALUES`, one over pageviews for the `page` dimension. Re-running
 * a day is idempotent and self-correcting (late pageviews of an open visit are picked up).
 *
 * The range is clamped to the raw-event retention window, so a rollup of a pruned day can never
 * erase its rows. Afterwards the Audience cache of every shop that has rows in the range is busted.
 */
export async function rollupAudience(
    fromDay: string,
    toDay: string,
    options: { tenantId?: number; now?: Date } = {},
): Promise<{ from: string; to: string; rows: number; tenants: number[] }> {
    const today = DateTime.fromJSDate(options.now ?? new Date(), { zone: AUDIENCE_TZ }).startOf("day");
    const floor = today.minus({ days: EVENTS_RETENTION_DAYS - 1 });
    let from = DateTime.fromISO(fromDay, { zone: AUDIENCE_TZ }).startOf("day");
    const to = DateTime.fromISO(toDay, { zone: AUDIENCE_TZ }).startOf("day");
    if (!from.isValid || !to.isValid) throw new Error(`audience-rollup: invalid range ${fromDay}..${toDay}`);
    if (from < floor) from = floor;
    if (from > to) return { from: from.toISODate()!, to: to.toISODate()!, rows: 0, tenants: [] };

    const bounds = {
        fromDay: from.toISODate()!,
        toDay: to.toISODate()!,
        fromTs: from.toUTC().toISO()!,
        toTs: to.plus({ days: 1 }).toUTC().toISO()!,
        tz: AUDIENCE_TZ,
    };
    const tenantFilter = options.tenantId === undefined ? "" : "AND tenant_id = :tenantId";
    const params = options.tenantId === undefined ? bounds : { ...bounds, tenantId: options.tenantId };

    const rows = await db.connection("postgres_admin").transaction(async (trx) => {
        await trx.rawQuery(`DELETE FROM analytics_daily WHERE day BETWEEN :fromDay AND :toDay ${tenantFilter}`, params);

        const visits = await trx.rawQuery(
            `INSERT INTO analytics_daily
                (tenant_id, day, dimension, key, sessions, visitors, pageviews, bounces, checkout_sessions, orders, revenue, computed_at)
             SELECT s.tenant_id, s.day, d.dimension, d.key,
                    COUNT(*), COUNT(DISTINCT s.visitor_hash), SUM(s.pageviews),
                    COUNT(*) FILTER (WHERE s.pageviews = 1),
                    COUNT(*) FILTER (WHERE s.reached_checkout),
                    COUNT(s.order_id), COALESCE(SUM(s.order_total), 0), now()
             FROM (
                 SELECT *, (started_at AT TIME ZONE :tz)::date AS day,
                        CASE WHEN customer_id IS NULL THEN 'guest' ELSE 'member' END AS audience
                 FROM analytics_sessions
                 WHERE started_at >= :fromTs AND started_at < :toTs ${tenantFilter}
             ) s
             CROSS JOIN LATERAL (VALUES
                 ('total', ''),
                 ('device', s.device),
                 ('os', s.os),
                 ('browser', s.browser),
                 ('screen', COALESCE(s.screen, 'unknown')),
                 ('language', COALESCE(s.language, 'unknown')),
                 ('source', s.source),
                 ('referrer', s.source || ':' || COALESCE(s.source_name, '')),
                 ('landing', s.landing_path),
                 ('visitor', CASE WHEN s.is_new_visitor THEN 'new' ELSE 'returning' END),
                 ('audience', s.audience),
                 ('device_audience', s.device || ':' || s.audience),
                 ('campaign', s.utm_campaign)
             ) AS d(dimension, key)
             WHERE d.key IS NOT NULL
             GROUP BY s.tenant_id, s.day, d.dimension, d.key`,
            params,
        );

        const pages = await trx.rawQuery(
            `INSERT INTO analytics_daily
                (tenant_id, day, dimension, key, sessions, visitors, pageviews, computed_at)
             SELECT e.tenant_id, (e.occurred_at AT TIME ZONE :tz)::date, 'page', e.path,
                    COUNT(DISTINCT e.session_id), COUNT(DISTINCT s.visitor_hash), COUNT(*), now()
             FROM analytics_events e
             INNER JOIN analytics_sessions s ON s.id = e.session_id
             WHERE e.occurred_at >= :fromTs AND e.occurred_at < :toTs ${tenantFilter.replace("tenant_id", "e.tenant_id")}
             GROUP BY 1, 2, 4`,
            params,
        );
        const vitals = await rollupVitalsDays(trx, today, from, to, options.tenantId);
        return Number(visits.rowCount ?? 0) + Number(pages.rowCount ?? 0) + vitals;
    });

    const touched = await db.connection("postgres_admin").rawQuery<{ rows: Array<{ tenant_id: string | number }> }>(
        `SELECT tenant_id FROM analytics_daily WHERE day BETWEEN :fromDay AND :toDay ${tenantFilter}
             UNION
             SELECT tenant_id FROM analytics_vitals_daily WHERE day BETWEEN :fromDay AND :toDay ${tenantFilter}`,
        params,
    );
    const tenants = touched.rows.map((row) => Number(row.tenant_id));
    if (options.tenantId !== undefined && !tenants.includes(options.tenantId)) tenants.push(options.tenantId);
    if (tenants.length > 0) {
        await cache.deleteByTag({ tags: tenants.map((id) => CacheTags.adminAudience(id)) });
    }
    return { from: bounds.fromDay, to: bounds.toDay, rows, tenants };
}

/**
 * Rebuild `analytics_vitals_daily` for `[from, to]` (clamped to the 30-day raw window, so an old
 * day's rollup is never erased by a rebuild) inside the Audience rollup's transaction: delete the
 * range, then one grouped `INSERT … SELECT` fanning each sample out to every dimension with a
 * `LATERAL VALUES`, computing the p75 (`percentile_cont(0.75)`) and the rating counts per group.
 */
async function rollupVitalsDays(
    trx: TransactionClientContract,
    today: DateTime,
    fromDay: DateTime,
    to: DateTime,
    tenantId: number | undefined,
): Promise<number> {
    const floor = today.minus({ days: VITALS_RETENTION_DAYS - 1 });
    const from = fromDay < floor ? floor : fromDay;
    if (from > to) return 0;
    const params: Record<string, string | number> = {
        fromDay: from.toISODate()!,
        toDay: to.toISODate()!,
        fromTs: from.toUTC().toISO()!,
        toTs: to.plus({ days: 1 }).toUTC().toISO()!,
        tz: AUDIENCE_TZ,
        minPageVisitors: VITALS_PAGE_MIN_VISITORS,
    };
    if (tenantId !== undefined) params.tenantId = tenantId;
    const tenantFilter = tenantId === undefined ? "" : "AND tenant_id = :tenantId";
    await trx.rawQuery(`DELETE FROM analytics_vitals_daily WHERE day BETWEEN :fromDay AND :toDay ${tenantFilter}`, params);
    const inserted = await trx.rawQuery(
        `INSERT INTO analytics_vitals_daily
            (tenant_id, day, metric, dimension, key, samples, p75, good, ni, poor, computed_at)
         SELECT v.tenant_id, v.day, v.metric, d.dimension, d.key, COUNT(*),
                percentile_cont(0.75) WITHIN GROUP (ORDER BY v.value),
                COUNT(*) FILTER (WHERE v.rating = 'good'),
                COUNT(*) FILTER (WHERE v.rating = 'ni'),
                COUNT(*) FILTER (WHERE v.rating = 'poor'),
                now()
         FROM (
             SELECT *, (occurred_at AT TIME ZONE :tz)::date AS day
             FROM analytics_vitals
             WHERE occurred_at >= :fromTs AND occurred_at < :toTs ${tenantFilter}
         ) v
         LEFT JOIN (
             SELECT tenant_id, (occurred_at AT TIME ZONE :tz)::date AS day, path
             FROM analytics_vitals
             WHERE occurred_at >= :fromTs AND occurred_at < :toTs ${tenantFilter}
             GROUP BY 1, 2, 3
             HAVING COUNT(DISTINCT visitor_hash) >= :minPageVisitors
         ) seen ON seen.tenant_id = v.tenant_id AND seen.day = v.day AND seen.path = v.path
         CROSS JOIN LATERAL (VALUES
             ('total', ''),
             ('device', v.device),
             ('page_type', v.page_type),
             ('page', CASE WHEN seen.path IS NOT NULL THEN v.path END),
             ('device_page_type', v.device || ':' || v.page_type)
         ) AS d(dimension, key)
         WHERE d.key IS NOT NULL
         GROUP BY v.tenant_id, v.day, v.metric, d.dimension, d.key`,
        params,
    );
    return Number(inserted.rowCount ?? 0);
}

/** The scheduled rollup: yesterday and today so far (late pageviews of last night's visits land). */
export function rollupRecentAudience(now: Date = new Date()) {
    const today = DateTime.fromJSDate(now, { zone: AUDIENCE_TZ }).startOf("day");
    return rollupAudience(today.minus({ days: 1 }).toISODate()!, today.toISODate()!, { now });
}

/**
 * Retention: drop raw pageviews older than {@link EVENTS_RETENTION_DAYS} and sessions older than
 * {@link SESSIONS_RETENTION_DAYS} (their pageviews go with them). Both deletes are range scans on
 * the BRIN-indexed timestamps. Rollups (`analytics_daily`, aggregates only) are kept.
 */
export async function pruneAudience(
    now: Date = new Date(),
): Promise<{ events: number; sessions: number; vitals: number; vitalsDaily: number }> {
    const admin = db.connection("postgres_admin");
    const eventsCutoff = new Date(now.getTime() - EVENTS_RETENTION_DAYS * 86_400_000);
    const sessionsCutoff = new Date(now.getTime() - SESSIONS_RETENTION_DAYS * 86_400_000);
    const vitalsCutoff = new Date(now.getTime() - VITALS_RETENTION_DAYS * 86_400_000);
    const vitalsDailyCutoff = DateTime.fromJSDate(now, { zone: AUDIENCE_TZ })
        .minus({ days: VITALS_DAILY_RETENTION_DAYS })
        .toISODate()!;
    const events = await admin.rawQuery("DELETE FROM analytics_events WHERE occurred_at < ?", [eventsCutoff]);
    const vitals = await admin.rawQuery("DELETE FROM analytics_vitals WHERE occurred_at < ?", [vitalsCutoff]);
    const sessions = await admin.rawQuery("DELETE FROM analytics_sessions WHERE started_at < ?", [sessionsCutoff]);
    const vitalsDaily = await admin.rawQuery("DELETE FROM analytics_vitals_daily WHERE day < ?", [vitalsDailyCutoff]);
    return {
        events: Number(events.rowCount ?? 0),
        sessions: Number(sessions.rowCount ?? 0),
        vitals: Number(vitals.rowCount ?? 0),
        vitalsDaily: Number(vitalsDaily.rowCount ?? 0),
    };
}
