import { CacheInvalidation } from "#services/cache_invalidation";
import { ORDER_LISTED_SQL } from "#services/orders/listed_orders";
import { MAX_SESSION_PRODUCT_VIEWS, SALE_STATUSES } from "#services/recs/popularity";
import { notSampleOrderSql } from "#services/samples/sample_kinds";
import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * "Trending this week" (W16, `docs/recommendations-reference.md`, P2.2):
 *
 * ```
 * trend(i) = (c_s(i) + α) / (c_l(i) · T_s / T_l + α) · ln(1 + c_s(i))      α = 3
 *            c_s, c_l = weighted events (view 1, cart add 3, purchase 5) in the short and long windows
 *            T0–T1 shops: 3 days vs 28 days;  T2+: 24 hours vs 7 days
 * gate:      at least 3 distinct visitors viewed it in the short window, else trend = 0
 * ```
 *
 * The first factor is how much faster than its usual pace the item moves now (smoothed by α, so a
 * cold item with one view is not "trending"); the second keeps a 2-event spike below a steady seller.
 * The distinct-visitor gate means one shopper's cart can never make an item trending. Staff orders,
 * synthetic sessions and scraper sessions (> 60 product views) never count, as for `pop(i)`.
 *
 * `trend` lives in `product_stats`: written by the nightly run, and refreshed hourly for T2+ shops with
 * events in the last hour (`recs-trend`). It is offered on rails only (`sort=trending`), never as a
 * paginated listing's sort: ranks that move hourly would repeat or drop items between pages.
 */

export const TREND_ALPHA = 3;
/** Distinct visitors an item needs in the short window (W16). */
export const TREND_MIN_VISITORS = 3;
/** The tier from which the windows shrink to 24 h vs 7 days and the score is refreshed hourly. */
export const TREND_HOURLY_TIER = 2;

const WEIGHT = { view: 1, cart: 3, purchase: 5 } as const;

export interface TrendWindows {
    shortHours: number;
    longHours: number;
}

/** The windows of a shop's tier. */
export function trendWindows(tier: number): TrendWindows {
    return tier >= TREND_HOURLY_TIER ? { shortHours: 24, longHours: 7 * 24 } : { shortHours: 3 * 24, longHours: 28 * 24 };
}

/** trend(i) (pure); 0 below the distinct-visitor gate. */
export function trendScore(input: { short: number; long: number; visitors: number }, windows: TrendWindows): number {
    if (input.visitors < TREND_MIN_VISITORS || input.short <= 0) return 0;
    const expected = input.long * (windows.shortHours / windows.longHours);
    return ((input.short + TREND_ALPHA) / (expected + TREND_ALPHA)) * Math.log(1 + input.short);
}

const TREND_SQL = (windows: TrendWindows) => `
WITH params AS (
    SELECT ?::bigint AS tenant_id, ?::timestamptz AS now,
           ?::timestamptz - interval '${windows.shortHours} hours' AS short_from,
           ?::timestamptz - interval '${windows.longHours} hours' AS long_from
),
clean_sessions AS (
    SELECT s.id, s.visitor_hash
      FROM analytics_sessions s CROSS JOIN params
     WHERE s.tenant_id = params.tenant_id AND NOT s.synthetic AND s.last_seen_at >= params.long_from
       AND (SELECT count(*) FROM analytics_events x WHERE x.session_id = s.id AND x.product_id IS NOT NULL) <= ${MAX_SESSION_PRODUCT_VIEWS}
),
views AS (
    SELECT e.product_id,
           count(*) FILTER (WHERE e.occurred_at >= params.short_from) * ${WEIGHT.view} AS short_w,
           count(*) * ${WEIGHT.view} AS long_w,
           count(DISTINCT cs.visitor_hash) FILTER (WHERE e.occurred_at >= params.short_from) AS visitors
      FROM analytics_events e
      JOIN clean_sessions cs ON cs.id = e.session_id
      CROSS JOIN params
     WHERE e.tenant_id = params.tenant_id AND e.product_id IS NOT NULL
       AND e.occurred_at >= params.long_from AND e.occurred_at <= params.now
     GROUP BY e.product_id
),
carts AS (
    SELECT ci.product_id,
           count(*) FILTER (WHERE ci.created_at >= params.short_from) * ${WEIGHT.cart} AS short_w,
           count(*) * ${WEIGHT.cart} AS long_w
      FROM cart_items ci CROSS JOIN params
     WHERE ci.tenant_id = params.tenant_id AND ci.created_at >= params.long_from AND ci.created_at <= params.now
     GROUP BY ci.product_id
),
buys AS (
    SELECT li.product_id,
           count(*) FILTER (WHERE o.created_at >= params.short_from) * ${WEIGHT.purchase} AS short_w,
           count(*) * ${WEIGHT.purchase} AS long_w
      FROM order_line_items li
      JOIN orders o ON o.id = li.order_id
      CROSS JOIN params
     WHERE li.tenant_id = params.tenant_id AND o.tenant_id = params.tenant_id AND li.product_id IS NOT NULL
       AND o.status::text IN (${SALE_STATUSES.map((s) => `'${s}'`).join(", ")})
       AND NOT o.placed_by_staff AND o.deleted_at IS NULL AND ${notSampleOrderSql("o")}
       AND o.created_at >= params.long_from AND o.created_at <= params.now
     GROUP BY li.product_id
)
SELECT ids.product_id,
       COALESCE(v.short_w, 0) + COALESCE(c.short_w, 0) + COALESCE(b.short_w, 0) AS short_w,
       COALESCE(v.long_w, 0) + COALESCE(c.long_w, 0) + COALESCE(b.long_w, 0) AS long_w,
       COALESCE(v.visitors, 0) AS visitors
  FROM (SELECT product_id FROM views UNION SELECT product_id FROM carts UNION SELECT product_id FROM buys) ids
  LEFT JOIN views v ON v.product_id = ids.product_id
  LEFT JOIN carts c ON c.product_id = ids.product_id
  LEFT JOIN buys b ON b.product_id = ids.product_id`;

/** Every product's trend score in the current shop (RLS-scoped); products absent from the map score 0. */
export async function loadTrendScores(now: Date, tier: number): Promise<Map<number, number>> {
    const windows = trendWindows(tier);
    const result = await currentTrx().rawQuery<{
        rows: Array<{
            product_id: string | number;
            short_w: string | number;
            long_w: string | number;
            visitors: string | number;
        }>;
    }>(TREND_SQL(windows), [String(currentTenantId()), now, now, now]);
    const scores = new Map<number, number>();
    for (const row of result.rows) {
        const score = trendScore(
            { short: Number(row.short_w), long: Number(row.long_w), visitors: Number(row.visitors) },
            windows,
        );
        if (score > 0) scores.set(Number(row.product_id), score);
    }
    return scores;
}

/** How many of the top trending items a rail could show: a change among them busts the rails. */
const TREND_WATCH = 48;

/** The ids of the top trending items, best first (ties by id). */
export function topTrending(scores: ReadonlyMap<number, number>, limit: number = TREND_WATCH): number[] {
    return [...scores]
        .sort((a, b) => b[1] - a[1] || a[0] - b[0])
        .slice(0, limit)
        .map(([id]) => id);
}

/**
 * The hourly refresh (T2+ shops, `recs-trend`): rewrite `product_stats.trend` for the current shop and
 * bust the product lists only when the visible top of the trending order moved.
 */
export async function refreshShopTrend(now: Date = new Date()): Promise<{ tier: number; trending: number; changed: boolean }> {
    const trx = currentTrx();
    const tenantId = currentTenantId();
    const tenant = String(tenantId);
    const state = await trx.rawQuery<{ rows: Array<{ tier: number }> }>("SELECT tier FROM rec_shop_state WHERE tenant_id = ?", [
        tenant,
    ]);
    const tier = Number(state.rows[0]?.tier ?? 0);
    const before = await trx.rawQuery<{ rows: Array<{ product_id: string | number; trend: number }> }>(
        "SELECT product_id, trend FROM product_stats WHERE tenant_id = ? AND trend > 0",
        [tenant],
    );
    const previous = topTrending(new Map(before.rows.map((row) => [Number(row.product_id), Number(row.trend)])));
    const scores = await loadTrendScores(now, tier);
    const ids = [...scores.keys()];
    await trx.rawQuery(
        "UPDATE product_stats SET trend = 0 WHERE tenant_id = ? AND trend <> 0 AND NOT (product_id = ANY(?::bigint[]))",
        [tenant, ids],
    );
    if (ids.length > 0) {
        await trx.rawQuery(
            `UPDATE product_stats ps SET trend = u.trend
               FROM unnest(?::bigint[], ?::real[]) AS u(product_id, trend)
              WHERE ps.tenant_id = ? AND ps.product_id = u.product_id AND ps.trend IS DISTINCT FROM u.trend`,
            [ids, ids.map((id) => scores.get(id)!), tenant] as never,
        );
    }
    const next = topTrending(scores);
    const changed = previous.length !== next.length || previous.some((id, index) => next[index] !== id);
    if (changed) await CacheInvalidation.popularityRanksChanged(tenantId, trx);
    return { tier, trending: scores.size, changed };
}

/** Whether the current shop had any product view, cart add or order in the last hour (the hourly refresh's trigger). */
export async function hadRecentActivity(now: Date = new Date()): Promise<boolean> {
    const tenant = String(currentTenantId());
    const result = await currentTrx().rawQuery<{ rows: Array<{ active: boolean }> }>(
        `SELECT EXISTS (SELECT 1 FROM analytics_events WHERE tenant_id = ? AND product_id IS NOT NULL
                          AND occurred_at >= ?::timestamptz - interval '1 hour')
             OR EXISTS (SELECT 1 FROM cart_items WHERE tenant_id = ? AND created_at >= ?::timestamptz - interval '1 hour')
             OR EXISTS (SELECT 1 FROM orders WHERE tenant_id = ? AND ${ORDER_LISTED_SQL} AND ${notSampleOrderSql()} AND created_at >= ?::timestamptz - interval '1 hour') AS active`,
        [tenant, now, tenant, now, tenant, now],
    );
    return result.rows[0]?.active === true;
}
