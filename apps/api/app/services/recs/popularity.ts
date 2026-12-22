import { CacheInvalidation } from "#services/cache_invalidation";
import { loadHonestDiscounts } from "#services/recs/reference_price";
import { loadTrendScores, topTrending } from "#services/recs/trending";
import { notSampleOrderSql } from "#services/samples/sample_kinds";
import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * Honest best sellers (decision D11, `docs/recommendations-reference.md`). The storefront `popularity`
 * sort keeps its key and its «پرفروش‌ترین» / "Best selling" label but now reads the nightly
 * `product_stats.popularity_rank`:
 *
 * ```
 * sold(i)   = Σ_orders min(qty, 3) · 2^(−age / 30 days)   last 90 days; on_hold / processing / completed;
 *             0 unless buyers(i) ≥ 2                      no staff orders, no deleted orders
 * buyers(i) = distinct buyers in 90 days                  the customer id, else the order's billing phone
 * pop(i)    = Σ_e w(type_e) · 2^(−age_e / 7 days)         product views 1, cart adds 3, purchases 5; 90 days
 * ```
 *
 * A shop clears the "Best sellers" bar with at least {@link BEST_SELLERS_MIN_ORDERS} qualifying
 * orders in 90 days and at least {@link BEST_SELLERS_MIN_ITEMS} listed products bought by
 * {@link MIN_DISTINCT_BUYERS} or more distinct buyers; the rank then orders by `sold`, then `pop`,
 * then the review count. Below the bar it ranks by engagement (`pop`, then reviews). Either way the
 * last tie-breaks are the newest product, then the id, and the basis is reported as `ranked_by`.
 * Ranks are frozen once a night so paginated lists never repeat or drop an item between pages.
 */

export type RankedBy = "sales" | "engagement";

/** Order statuses that count as a sale (cash / bank-transfer orders wait in `on_hold`). */
export const SALE_STATUSES = ["on_hold", "processing", "completed"] as const;
export const BEST_SELLERS_MIN_ORDERS = 20;
export const BEST_SELLERS_MIN_ITEMS = 4;
export const MIN_DISTINCT_BUYERS = 2;
/** Sessions with more product views than this are bots or scrapers, not shoppers. */
export const MAX_SESSION_PRODUCT_VIEWS = 60;

/** Signal weights and half-lives. */
const WEIGHT = { view: 1, cart: 3, purchase: 5 } as const;
const POP_HALF_LIFE_DAYS = 7;
const SOLD_HALF_LIFE_DAYS = 30;
const SOLD_UNIT_CAP = 3;
const WINDOW_DAYS = 90;

/** Tiers: 0 cold, 1 warm, 2 active, 3 large. */
export function shopTier(views90d: number, sellable: number): number {
    if (views90d > 250_000 || sellable > 20_000) return 3;
    if (views90d < 1_000 || sellable < 30) return 0;
    if (views90d >= 10_000) return 2;
    return 1;
}

/** One product's inputs to the rank. */
export interface RankInput {
    productId: number;
    sold: number;
    buyers: number;
    pop: number;
    reviewCount: number;
    createdAt: Date;
}

/** The basis a shop's rank uses tonight. */
export function rankBasis(qualifyingOrders: number, listedBestSellerItems: number): RankedBy {
    return qualifyingOrders >= BEST_SELLERS_MIN_ORDERS && listedBestSellerItems >= BEST_SELLERS_MIN_ITEMS
        ? "sales"
        : "engagement";
}

/** `sold` as the rank sees it: an item fewer than two distinct people bought ranks by `pop` instead. */
export function effectiveSold(input: Pick<RankInput, "sold" | "buyers">): number {
    return input.buyers >= MIN_DISTINCT_BUYERS ? input.sold : 0;
}

/** The products in rank order (pure). */
export function rankProducts(inputs: ReadonlyArray<RankInput>, basis: RankedBy): number[] {
    const key = (input: RankInput) => (basis === "sales" ? effectiveSold(input) : 0);
    return [...inputs]
        .sort(
            (a, b) =>
                key(b) - key(a) ||
                b.pop - a.pop ||
                b.reviewCount - a.reviewCount ||
                b.createdAt.getTime() - a.createdAt.getTime() ||
                a.productId - b.productId,
        )
        .map((input) => input.productId);
}

interface StatsRow {
    id: string | number;
    review_count: number;
    created_at: Date;
    listed: boolean;
    sellable: boolean;
    discounted: boolean;
    sold: string | number | null;
    buyers: string | number | null;
    units_30d: string | number | null;
    pop_views: string | number | null;
    pop_carts: string | number | null;
    pop_buys: string | number | null;
    visitors_7d: string | number | null;
    views_30d: string | number | null;
    views_90d: string | number | null;
}

/**
 * One query for every product's counters (views from `analytics_events.product_id`, cart adds,
 * qualifying order lines). Every table carries the explicit tenant predicate (defence in depth on
 * top of RLS).
 */
// oxlint-disable-next-line raayti/orders-listed-scope -- sold statuses only (on hold, processing, completed); an unpaid document order is never in one
const STATS_SQL = `
WITH params AS (SELECT ?::bigint AS tenant_id, ?::timestamptz AS now),
orders_q AS (
    SELECT o.id, o.created_at,
           COALESCE('c:' || o.customer_id::text,
                    'p:' || NULLIF(right(regexp_replace(COALESCE(a.phone, ''), '\\D', '', 'g'), 10), ''),
                    'o:' || o.id::text) AS buyer
      FROM orders o
      CROSS JOIN params
      LEFT JOIN order_addresses a ON a.order_id = o.id AND a.kind = 'billing' AND a.tenant_id = params.tenant_id
     WHERE o.tenant_id = params.tenant_id
       AND o.status::text IN (${SALE_STATUSES.map((s) => `'${s}'`).join(", ")})
       AND NOT o.placed_by_staff
       AND ${notSampleOrderSql("o")}
       AND o.deleted_at IS NULL
       AND o.created_at >= params.now - interval '${WINDOW_DAYS} days'
       AND o.created_at <= params.now
),
sales AS (
    SELECT li.product_id,
           sum(least(li.quantity, ${SOLD_UNIT_CAP}) * power(2, -extract(epoch FROM (params.now - oq.created_at)) / ${SOLD_HALF_LIFE_DAYS * 86_400})) AS sold,
           count(DISTINCT oq.buyer) AS buyers,
           sum(li.quantity) FILTER (WHERE oq.created_at >= params.now - interval '30 days') AS units_30d,
           sum(${WEIGHT.purchase} * power(2, -extract(epoch FROM (params.now - oq.created_at)) / ${POP_HALF_LIFE_DAYS * 86_400})) AS pop_buys
      FROM order_line_items li
      JOIN orders_q oq ON oq.id = li.order_id
      CROSS JOIN params
     WHERE li.tenant_id = params.tenant_id AND li.product_id IS NOT NULL
     GROUP BY li.product_id
),
clean_sessions AS (
    SELECT s.id, s.visitor_hash
      FROM analytics_sessions s
      CROSS JOIN params
     WHERE s.tenant_id = params.tenant_id
       AND NOT s.synthetic
       AND s.last_seen_at >= params.now - interval '${WINDOW_DAYS} days'
       AND (SELECT count(*) FROM analytics_events x
             WHERE x.session_id = s.id AND x.product_id IS NOT NULL) <= ${MAX_SESSION_PRODUCT_VIEWS}
),
views AS (
    SELECT e.product_id,
           sum(${WEIGHT.view} * power(2, -extract(epoch FROM (params.now - e.occurred_at)) / ${POP_HALF_LIFE_DAYS * 86_400})) AS pop_views,
           count(DISTINCT cs.visitor_hash) FILTER (WHERE e.occurred_at >= params.now - interval '7 days') AS visitors_7d,
           count(*) FILTER (WHERE e.occurred_at >= params.now - interval '30 days') AS views_30d,
           count(*) AS views_90d
      FROM analytics_events e
      JOIN clean_sessions cs ON cs.id = e.session_id
      CROSS JOIN params
     WHERE e.tenant_id = params.tenant_id
       AND e.product_id IS NOT NULL
       AND e.occurred_at >= params.now - interval '${WINDOW_DAYS} days'
       AND e.occurred_at <= params.now
     GROUP BY e.product_id
),
carts AS (
    SELECT ci.product_id,
           sum(${WEIGHT.cart} * power(2, -extract(epoch FROM (params.now - ci.created_at)) / ${POP_HALF_LIFE_DAYS * 86_400})) AS pop_carts
      FROM cart_items ci
      CROSS JOIN params
     WHERE ci.tenant_id = params.tenant_id
       AND ci.created_at >= params.now - interval '${WINDOW_DAYS} days'
       AND ci.created_at <= params.now
     GROUP BY ci.product_id
)
SELECT p.id, p.review_count, p.created_at,
       (p.status = 'publish') AS listed,
       (p.status = 'publish' AND p.stock_status <> 'outofstock') AS sellable,
       (p.current_price IS NOT NULL AND p.regular_price IS NOT NULL AND p.current_price < p.regular_price) AS discounted,
       s.sold, s.buyers, s.units_30d, v.pop_views, c.pop_carts, s.pop_buys, v.visitors_7d, v.views_30d, v.views_90d
  FROM products p
  CROSS JOIN params
  LEFT JOIN sales s ON s.product_id = p.id
  LEFT JOIN views v ON v.product_id = p.id
  LEFT JOIN carts c ON c.product_id = p.id
 WHERE p.tenant_id = params.tenant_id AND p.deleted_at IS NULL`;

const num = (value: string | number | null | undefined): number => (value === null || value === undefined ? 0 : Number(value));

export interface ShopStatsResult {
    tenantId: number;
    products: number;
    rankedBy: RankedBy;
    tier: number;
    /** Whether any rank (or the basis) moved, so cached listings were busted. */
    ranksChanged: boolean;
}

/**
 * Recompute the current shop's `product_stats` (counters, reference price, the frozen
 * `popularity_rank`) and its `rec_shop_state`, under its RLS context (`forEachTenant`). When a rank or
 * the basis moved, busts the shop's product lists (API cache + storefront tags) after commit.
 */
export async function computeShopStats(now: Date = new Date()): Promise<ShopStatsResult> {
    const trx = currentTrx();
    const tenantId = currentTenantId();
    const tenant = String(tenantId);

    const result = await trx.rawQuery<{ rows: StatsRow[] }>(STATS_SQL, [tenant, now]);
    const rows = result.rows;

    const orderCount = await trx.rawQuery<{ rows: Array<{ n: string | number }> }>(
        // oxlint-disable-next-line raayti/orders-listed-scope -- sold statuses only (on hold, processing, completed); an unpaid document order is never in one
        `SELECT count(*) AS n FROM orders o
          WHERE o.tenant_id = ? AND o.status::text IN (${SALE_STATUSES.map(() => "?").join(", ")})
            AND NOT o.placed_by_staff AND o.deleted_at IS NULL AND ${notSampleOrderSql("o")}
            AND o.created_at >= ?::timestamptz - interval '${WINDOW_DAYS} days' AND o.created_at <= ?::timestamptz`,
        [tenant, ...SALE_STATUSES, now, now],
    );
    const qualifyingOrders = num(orderCount.rows[0]?.n);

    const inputs: RankInput[] = rows.map((row) => ({
        productId: Number(row.id),
        sold: num(row.sold),
        buyers: num(row.buyers),
        pop: num(row.pop_views) + num(row.pop_carts) + num(row.pop_buys),
        reviewCount: num(row.review_count),
        createdAt: new Date(row.created_at),
    }));
    const listedBestSellers = rows.filter((row) => row.listed && num(row.buyers) >= MIN_DISTINCT_BUYERS).length;
    const rankedBy = rankBasis(qualifyingOrders, listedBestSellers);
    const order = rankProducts(inputs, rankedBy);
    const rank = new Map(order.map((id, index) => [id, index + 1]));

    const discounted = rows.filter((row) => row.discounted).map((row) => Number(row.id));
    const honest = await loadHonestDiscounts(discounted);

    const views90d = rows.reduce((sum, row) => sum + num(row.views_90d), 0);
    const sellable = rows.filter((row) => row.sellable).length;
    const tier = shopTier(views90d, sellable);

    /** Trending this week (W16): the tier's windows, gated on 3 distinct visitors. */
    const trend = await loadTrendScores(now, tier);

    const previous = await trx.rawQuery<{ rows: Array<{ product_id: string | number; popularity_rank: number; trend: number }> }>(
        "SELECT product_id, popularity_rank, trend FROM product_stats WHERE tenant_id = ?",
        [tenant],
    );
    const before = new Map(previous.rows.map((row) => [Number(row.product_id), Number(row.popularity_rank)]));
    const trendBefore = topTrending(
        new Map(previous.rows.filter((row) => Number(row.trend) > 0).map((row) => [Number(row.product_id), Number(row.trend)])),
    );
    const state = await trx.rawQuery<{ rows: Array<{ ranked_by: string }> }>(
        "SELECT ranked_by FROM rec_shop_state WHERE tenant_id = ?",
        [tenant],
    );
    const previousBasis = state.rows[0]?.ranked_by ?? null;

    const ids = rows.map((row) => Number(row.id));
    await trx.rawQuery("DELETE FROM product_stats WHERE tenant_id = ? AND NOT (product_id = ANY(?::bigint[]))", [tenant, ids]);
    if (ids.length > 0) {
        await trx.rawQuery(
            `INSERT INTO product_stats
                (tenant_id, product_id, pop, sold, trend, buyers_90d, visitors_7d, views_30d, units_30d, popularity_rank, ref_price, computed_at)
             SELECT ?::bigint, u.product_id, u.pop, u.sold, u.trend, u.buyers, u.visitors, u.views, u.units, u.rank, u.ref_price, ?::timestamptz
               FROM unnest(?::bigint[], ?::real[], ?::real[], ?::real[], ?::int[], ?::int[], ?::int[], ?::int[], ?::int[], ?::bigint[])
                    AS u(product_id, pop, sold, trend, buyers, visitors, views, units, rank, ref_price)
             ON CONFLICT (tenant_id, product_id) DO UPDATE SET
                pop = EXCLUDED.pop, sold = EXCLUDED.sold, trend = EXCLUDED.trend, buyers_90d = EXCLUDED.buyers_90d,
                visitors_7d = EXCLUDED.visitors_7d, views_30d = EXCLUDED.views_30d, units_30d = EXCLUDED.units_30d,
                popularity_rank = EXCLUDED.popularity_rank, ref_price = EXCLUDED.ref_price, computed_at = EXCLUDED.computed_at`,
            [
                tenant,
                now,
                ids,
                inputs.map((input) => input.pop),
                inputs.map((input) => input.sold),
                ids.map((id) => trend.get(id) ?? 0),
                inputs.map((input) => input.buyers),
                rows.map((row) => num(row.visitors_7d)),
                rows.map((row) => num(row.views_30d)),
                rows.map((row) => num(row.units_30d)),
                ids.map((id) => rank.get(id)!),
                ids.map((id) => honest.get(id)?.refPrice ?? null),
            ] as never,
        );
    }

    const counts = {
        products: rows.length,
        sellable,
        views_90d: views90d,
        orders_90d: qualifyingOrders,
        best_seller_items: listedBestSellers,
        trending_items: trend.size,
    };
    await trx.rawQuery(
        `INSERT INTO rec_shop_state (tenant_id, tier, counts, ranked_by, last_run_at)
         VALUES (?, ?, ?::jsonb, ?, ?::timestamptz)
         ON CONFLICT (tenant_id) DO UPDATE SET
            tier = EXCLUDED.tier, counts = rec_shop_state.counts || EXCLUDED.counts, ranked_by = EXCLUDED.ranked_by, last_run_at = EXCLUDED.last_run_at`,
        [tenant, tier, JSON.stringify(counts), rankedBy, now],
    );

    const trendAfter = topTrending(trend);
    const trendMoved = trendBefore.length !== trendAfter.length || trendBefore.some((id, index) => trendAfter[index] !== id);
    const ranksChanged =
        trendMoved ||
        previousBasis !== rankedBy ||
        before.size !== ids.length ||
        ids.some((id) => before.get(id) !== rank.get(id));
    if (ranksChanged) await CacheInvalidation.popularityRanksChanged(tenantId, trx);

    return { tenantId: Number(tenantId), products: rows.length, rankedBy, tier, ranksChanged };
}

/**
 * The basis the current shop's `popularity` rank uses (`engagement` until the first nightly run).
 * Read inside the listing's cached factory, so it costs one indexed lookup per cache miss.
 */
export async function currentRankedBy(): Promise<RankedBy> {
    const row = await currentTrx().rawQuery<{ rows: Array<{ ranked_by: string }> }>(
        "SELECT ranked_by FROM rec_shop_state WHERE tenant_id = ?",
        [String(currentTenantId())],
    );
    return row.rows[0]?.ranked_by === "sales" ? "sales" : "engagement";
}
