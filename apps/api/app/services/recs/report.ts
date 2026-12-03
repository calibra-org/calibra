import cache from "@adonisjs/cache/services/main";
import db from "@adonisjs/lucid/services/db";
import type { QueryClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";

import type { DayRange } from "#services/audience/report";
import { AUDIENCE_TZ, audienceToday } from "#services/audience/rollup";
import { CacheTags } from "#services/cache_keys";
import { REC_SOURCE, REC_WIDGET } from "#services/recs/codes";
import {
    type ExperimentRead,
    MIN_POOLED_HOLDOUT,
    MIN_SHOP_HOLDOUT,
    READ_WINDOW_DAYS,
    readExperiment,
    type Stratum,
} from "#services/recs/experiment";
import { SALE_STATUSES } from "#services/recs/popularity";
import { readRolloutPercent, REC_VARIANT, shopInRollout } from "#services/recs/rollout";
import { readRecommendationsSettings } from "#services/recs/settings";
import { currentTenantId, currentTrx } from "#services/tenant_context";
import { forEachTenant } from "#services/tenant_runner";

/**
 * Analytics → Recommendations (`GET /admin/reports/recommendations`, `docs/recommendations.md` §6.10,
 * §7.2–7.3, D20) and the `recs-rollup` schedule behind it.
 *
 * A merchant sees descriptive numbers for the shop (impressions, clicks, CTR, adds, orders that
 * involved a recommendation: direct and assisted, never summed) and the gain **measured across all
 * shops** against the 10% holdout. A shop-level gain appears only above 2,000 holdout visitors.
 */

/** The rollup row key of the pooled Deals-for-you read. */
export const PLATFORM_READ_KEY = "deals_for_you";

const num = (value: string | number | null | undefined): number => (value === null || value === undefined ? 0 : Number(value));

export interface RecsReportTotals {
    impressions: number;
    viewable: number;
    clicks: number;
    adds: number;
    /** Clicks per viewable impression (per impression when nothing was measured viewable); `null` without impressions. */
    ctr: number | null;
    orders_direct: number;
    orders_assisted: number;
    revenue_direct: number;
    revenue_assisted: number;
    /** Impressions that showed the public fallback (holdout or too little evidence). */
    fallback_impressions: number;
}

export interface PlatformRead extends ExperimentRead {
    window_days: number;
    data_days: number;
    computed_at: string;
}

export interface RecsReport {
    range: DayRange;
    personalization: { enabled: boolean; in_rollout: boolean; rollout_percent: number };
    totals: RecsReportTotals;
    daily: Array<{ day: string; impressions: number; clicks: number }>;
    shop_estimate: ExperimentRead;
    platform: PlatformRead | null;
    rolled_up_at: string | null;
}

/** Visitor-level arm counts per shop over the read window (eligible, analysed visits only). */
async function strataQuery(
    client: QueryClientContract,
    now: Date,
    tenantId: string | null,
): Promise<{ strata: Map<string, Stratum>; firstSeen: Date | null }> {
    const rows = await client.rawQuery<{
        rows: Array<{
            tenant_id: string | number;
            variant: number;
            n: string | number;
            x: string | number;
            first_seen: Date | string | null;
        }>;
    }>(
        `WITH v AS (
             SELECT tenant_id, visitor_hash, min(rec_variant) AS variant, bool_or(cart_adds > 0) AS added, min(started_at) AS first_seen
               FROM analytics_sessions
              WHERE rec_variant IS NOT NULL AND rec_eligible AND NOT synthetic
                AND started_at >= ?::timestamptz - interval '${READ_WINDOW_DAYS} days'
                ${tenantId === null ? "" : "AND tenant_id = ?"}
           GROUP BY tenant_id, visitor_hash
         )
         SELECT tenant_id, variant, count(*) AS n, count(*) FILTER (WHERE added) AS x, min(first_seen) AS first_seen
           FROM v GROUP BY tenant_id, variant`,
        (tenantId === null ? [now] : [now, tenantId]) as never,
    );
    const strata = new Map<string, Stratum>();
    let firstSeen: Date | null = null;
    for (const row of rows.rows) {
        const key = String(row.tenant_id);
        const stratum = strata.get(key) ?? { treatment: { n: 0, x: 0 }, holdout: { n: 0, x: 0 } };
        const arm = Number(row.variant) === REC_VARIANT.holdout ? stratum.holdout : stratum.treatment;
        arm.n += num(row.n);
        arm.x += num(row.x);
        strata.set(key, stratum);
        if (row.first_seen) {
            const seen = new Date(row.first_seen);
            if (!firstSeen || seen < firstSeen) firstSeen = seen;
        }
    }
    return { strata, firstSeen };
}

const daysSince = (from: Date | null, now: Date) => (from ? Math.floor((now.getTime() - from.getTime()) / 86_400_000) : 0);

/** The pooled read across every shop, computed on `postgres_admin` and stored for the admin card. */
export async function computePlatformRead(now: Date = new Date()): Promise<PlatformRead> {
    const admin = db.connection("postgres_admin");
    const { strata, firstSeen } = await strataQuery(admin, now, null);
    const dataDays = daysSince(firstSeen, now);
    const read: PlatformRead = {
        ...readExperiment([...strata.values()], { minHoldout: MIN_POOLED_HOLDOUT, days: dataDays }),
        window_days: READ_WINDOW_DAYS,
        data_days: dataDays,
        computed_at: now.toISOString(),
    };
    await admin
        .table("rec_platform_reads")
        .insert({ key: PLATFORM_READ_KEY, read: JSON.stringify(read), computed_at: now })
        .onConflict("key")
        .merge(["read", "computed_at"]);
    return read;
}

/** The stored pooled read, or `null` before the first rollup. */
export async function readPlatformRead(): Promise<PlatformRead | null> {
    const row = (await db.connection("postgres_admin").from("rec_platform_reads").where("key", PLATFORM_READ_KEY).first()) as
        | { read: PlatformRead | string }
        | undefined;
    if (!row) return null;
    return typeof row.read === "string" ? (JSON.parse(row.read) as PlatformRead) : row.read;
}

/** The current shop's report for a window of Tehran days (tenant context required). */
export async function computeRecsReport(range: DayRange, now: Date = new Date()): Promise<RecsReport> {
    const trx = currentTrx();
    const tenant = String(currentTenantId());
    const widget = REC_WIDGET.deals_for_you;
    const totalsRow = await trx.rawQuery<{ rows: Array<Record<string, string | number | null>> }>(
        `SELECT COALESCE(sum(impressions), 0) AS impressions, COALESCE(sum(viewable), 0) AS viewable,
                COALESCE(sum(clicks), 0) AS clicks, COALESCE(sum(adds), 0) AS adds,
                COALESCE(sum(orders_direct), 0) AS orders_direct, COALESCE(sum(orders_assisted), 0) AS orders_assisted,
                COALESCE(sum(revenue_direct), 0) AS revenue_direct, COALESCE(sum(revenue_assisted), 0) AS revenue_assisted,
                COALESCE(sum(impressions) FILTER (WHERE source = ?), 0) AS fallback_impressions
           FROM rec_daily WHERE tenant_id = ? AND widget = ? AND day BETWEEN ?::date AND ?::date`,
        [REC_SOURCE.fallback, tenant, widget, range.from, range.to],
    );
    const t = totalsRow.rows[0] ?? {};
    const impressions = num(t.impressions);
    const viewable = num(t.viewable);
    const clicks = num(t.clicks);
    const daily = await trx.rawQuery<{
        rows: Array<{ day: Date | string; impressions: string | number; clicks: string | number }>;
    }>(
        `SELECT day, sum(impressions) AS impressions, sum(clicks) AS clicks
           FROM rec_daily WHERE tenant_id = ? AND widget = ? AND day BETWEEN ?::date AND ?::date
       GROUP BY day ORDER BY day`,
        [tenant, widget, range.from, range.to],
    );
    const { strata, firstSeen } = await strataQuery(trx, now, tenant);
    const settings = await readRecommendationsSettings();
    const percent = await readRolloutPercent();
    const platform = await readPlatformRead();
    return {
        range,
        personalization: {
            enabled: settings.personalization,
            in_rollout: shopInRollout(currentTenantId(), percent),
            rollout_percent: percent,
        },
        totals: {
            impressions,
            viewable,
            clicks,
            adds: num(t.adds),
            ctr: impressions === 0 ? null : clicks / (viewable > 0 ? viewable : impressions),
            orders_direct: num(t.orders_direct),
            orders_assisted: num(t.orders_assisted),
            revenue_direct: num(t.revenue_direct),
            revenue_assisted: num(t.revenue_assisted),
            fallback_impressions: num(t.fallback_impressions),
        },
        daily: daily.rows.map((row) => ({
            day: row.day instanceof Date ? DateTime.fromJSDate(row.day).toISODate()! : String(row.day).slice(0, 10),
            impressions: num(row.impressions),
            clicks: num(row.clicks),
        })),
        shop_estimate: readExperiment([...strata.values()], { minHoldout: MIN_SHOP_HOLDOUT, days: daysSince(firstSeen, now) }),
        platform,
        rolled_up_at: platform?.computed_at ?? null,
    };
}

/**
 * Same-visit attribution for one shop (D20): for each (day, widget, source, variant) of a click,
 * the orders placed in that visit after the click (assisted, revenue = the order's total) and those
 * that contain the clicked product (direct, revenue = those lines). Staff and non-sale orders never
 * count. Rewrites the order columns of `rec_daily` for the given Tehran days.
 */
export async function rollupShopAttribution(fromDay: string, toDay: string): Promise<number> {
    const trx = currentTrx();
    const tenant = String(currentTenantId());
    await trx.rawQuery(
        `UPDATE rec_daily SET orders_direct = 0, orders_assisted = 0, revenue_direct = 0, revenue_assisted = 0
          WHERE tenant_id = ? AND day BETWEEN ?::date AND ?::date
            AND (orders_direct <> 0 OR orders_assisted <> 0 OR revenue_direct <> 0 OR revenue_assisted <> 0)`,
        [tenant, fromDay, toDay],
    );
    const result = await trx.rawQuery<{ rowCount: number }>(
        `WITH clicks AS (
             SELECT (e.occurred_at AT TIME ZONE '${AUDIENCE_TZ}')::date AS day, e.widget, e.source, e.variant,
                    e.product_id, e.occurred_at, s.order_id
               FROM rec_events e
               JOIN analytics_sessions s ON s.id = e.session_id AND s.tenant_id = e.tenant_id
              WHERE e.tenant_id = ? AND e.kind = 1 AND s.order_id IS NOT NULL
                AND (e.occurred_at AT TIME ZONE '${AUDIENCE_TZ}')::date BETWEEN ?::date AND ?::date
         ), per_order AS (
             SELECT c.day, c.widget, c.source, c.variant, c.order_id, max(o.grand_total) AS total,
                    array_agg(DISTINCT c.product_id) AS products
               FROM clicks c
               JOIN orders o ON o.id = c.order_id AND o.tenant_id = ? AND o.deleted_at IS NULL AND NOT o.placed_by_staff
                AND o.status::text IN (${SALE_STATUSES.map(() => "?").join(", ")})
              WHERE c.occurred_at <= o.created_at
           GROUP BY c.day, c.widget, c.source, c.variant, c.order_id
         ), scored AS (
             SELECT p.*, (SELECT sum(li.total) FROM order_line_items li WHERE li.order_id = p.order_id AND li.product_id = ANY(p.products)) AS direct_total
               FROM per_order p
         ), agg AS (
             SELECT day, widget, source, variant,
                    count(*) AS assisted, COALESCE(sum(total), 0) AS revenue_assisted,
                    count(*) FILTER (WHERE direct_total IS NOT NULL) AS direct, COALESCE(sum(direct_total), 0) AS revenue_direct
               FROM scored GROUP BY day, widget, source, variant
         )
         INSERT INTO rec_daily (tenant_id, day, widget, source, variant, orders_direct, orders_assisted, revenue_direct, revenue_assisted)
         SELECT ?, day, widget, source, variant, direct, assisted, revenue_direct, revenue_assisted FROM agg
         ON CONFLICT (tenant_id, day, widget, source, variant) DO UPDATE SET
            orders_direct = EXCLUDED.orders_direct, orders_assisted = EXCLUDED.orders_assisted,
            revenue_direct = EXCLUDED.revenue_direct, revenue_assisted = EXCLUDED.revenue_assisted`,
        [tenant, fromDay, toDay, tenant, ...SALE_STATUSES, tenant],
    );
    return result.rowCount ?? 0;
}

/**
 * `recs-rollup` (every 15 minutes): yesterday and today's attribution for every shop (each under its
 * own RLS context), the pooled platform read, then the Recommendations card cache of every shop.
 */
export async function rollupRecs(
    now: Date = new Date(),
    onlyTenantId?: number,
): Promise<{ shops: number; platform: PlatformRead }> {
    const today = audienceToday(now);
    const yesterday = DateTime.fromISO(today).minus({ days: 1 }).toISODate()!;
    const shops = await forEachTenant(async () => {
        await rollupShopAttribution(yesterday, today);
    }, onlyTenantId);
    const platform = await computePlatformRead(now);
    await cache.deleteByTag({ tags: shops.map((tenantId) => CacheTags.adminRecs(tenantId)) });
    return { shops: shops.length, platform };
}
