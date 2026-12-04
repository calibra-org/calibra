import { DateTime } from "luxon";

import type { DayRange } from "#services/audience/report";
import { AUDIENCE_TZ } from "#services/audience/rollup";
import { REC_EVENT_KIND, REC_SOURCE, REC_WIDGET, REC_WIDGET_KEYS, type RecWidgetKey } from "#services/recs/codes";
import { BEST_SELLERS_MIN_ITEMS, BEST_SELLERS_MIN_ORDERS } from "#services/recs/popularity";
import type { RecsReportTotals } from "#services/recs/report";
import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * The Analytics → Recommendations page's own reads (`docs/recommendations.md` §6.10, §7.2, D20),
 * beside the headline report in `#services/recs/report` (personalization state, the shop's own
 * estimate above the minimum sample, the pooled platform read):
 *
 * - `computeRecsWidgetsReport`: every widget's impressions, CTR, add rate, orders that involved it
 *   (direct and assisted, never summed) and fallback share; the shop's totals across widgets; the
 *   daily series; the data-maturity card's figures.
 * - `computeRecsTopProducts`: the most clicked recommended products.
 *
 * Descriptive numbers only: no per-widget or per-shop gain is ever computed here.
 */

const num = (value: unknown): number => (value === null || value === undefined ? 0 : Number(value));

/** One widget's numbers over the window. */
export interface RecsWidgetRow extends RecsReportTotals {
    widget: RecWidgetKey;
    /** Cart adds per viewable impression (per impression when nothing was measured viewable); `null` without impressions. */
    add_rate: number | null;
    /** Share of impressions that showed the widget's public fallback; `null` without impressions. */
    fallback_share: number | null;
}

/** Where the shop's data stands and what the next step needs (the "data maturity" card). */
export interface RecsMaturity {
    tier: number | null;
    last_run_at: string | null;
    ranked_by: "sales" | "engagement" | null;
    views_90d: number;
    sellable: number;
    orders_90d: number;
    best_seller_items: number;
    products_with_lists: number;
    pairs: { co_view: number; co_cart: number; co_buy: number };
    /** What the next tier needs, `null` at the top tier. */
    next_tier: { tier: number; views_needed: number; sellable_needed: number } | null;
    /** What "best sellers" from real sales still needs (both 0 once they qualify). */
    best_sellers: { orders_needed: number; items_needed: number };
}

export interface RecsWidgetsReport {
    range: DayRange;
    totals: RecsReportTotals;
    widgets: RecsWidgetRow[];
    daily: Array<{ day: string; impressions: number; clicks: number; orders_assisted: number }>;
    maturity: RecsMaturity;
}

/** Product views in 90 days each tier starts at (§3.2: T1 1,000, T2 10,000, T3 250,000). */
const TIER_VIEWS: Readonly<Record<number, number>> = { 1: 1_000, 2: 10_000, 3: 250_000 };
/** T1 also needs this many sellable products (§3.2). */
const TIER1_MIN_SELLABLE = 30;

const WIDGET_NAME = new Map<number, RecWidgetKey>(REC_WIDGET_KEYS.map((key) => [REC_WIDGET[key], key]));

type SumsRow = Record<string, string | number | null>;

const SUMS_SQL = `COALESCE(sum(impressions), 0) AS impressions, COALESCE(sum(viewable), 0) AS viewable,
                COALESCE(sum(clicks), 0) AS clicks, COALESCE(sum(adds), 0) AS adds,
                COALESCE(sum(orders_direct), 0) AS orders_direct, COALESCE(sum(orders_assisted), 0) AS orders_assisted,
                COALESCE(sum(revenue_direct), 0) AS revenue_direct, COALESCE(sum(revenue_assisted), 0) AS revenue_assisted,
                COALESCE(sum(impressions) FILTER (WHERE source = ?), 0) AS fallback_impressions`;

function totalsOf(row: SumsRow): RecsReportTotals {
    const impressions = num(row.impressions);
    const viewable = num(row.viewable);
    const clicks = num(row.clicks);
    return {
        impressions,
        viewable,
        clicks,
        adds: num(row.adds),
        ctr: impressions === 0 ? null : clicks / (viewable > 0 ? viewable : impressions),
        orders_direct: num(row.orders_direct),
        orders_assisted: num(row.orders_assisted),
        revenue_direct: num(row.revenue_direct),
        revenue_assisted: num(row.revenue_assisted),
        fallback_impressions: num(row.fallback_impressions),
    };
}

const dayOf = (value: Date | string) =>
    value instanceof Date ? DateTime.fromJSDate(value).toISODate()! : String(value).slice(0, 10);

/** What the next tier needs from where the shop stands (pure). */
export function nextTier(tier: number | null, views: number, sellable: number): RecsMaturity["next_tier"] {
    const current = tier ?? 0;
    if (current >= 3) return null;
    return {
        tier: current + 1,
        views_needed: Math.max(0, TIER_VIEWS[current + 1]! - views),
        sellable_needed: current === 0 ? Math.max(0, TIER1_MIN_SELLABLE - sellable) : 0,
    };
}

/** The shop's maturity from the nightly run's state (tenant context required). */
export async function loadRecsMaturity(): Promise<RecsMaturity> {
    const result = await currentTrx().rawQuery<{
        rows: Array<{
            tier: number | null;
            counts: Record<string, unknown> | null;
            ranked_by: string | null;
            last_run_at: Date | string | null;
        }>;
    }>("SELECT tier, counts, ranked_by, last_run_at FROM rec_shop_state WHERE tenant_id = ?", [String(currentTenantId())]);
    const row = result.rows[0];
    const counts = row?.counts ?? {};
    const neighbors = (counts.neighbors ?? {}) as { pairs?: Record<string, unknown>; products_with_lists?: unknown };
    const pairs = neighbors.pairs ?? {};
    const views = num(counts.views_90d);
    const sellable = num(counts.sellable);
    const orders = num(counts.orders_90d);
    const items = num(counts.best_seller_items);
    const tier = row?.tier ?? null;
    return {
        tier,
        last_run_at: row?.last_run_at ? new Date(row.last_run_at).toISOString() : null,
        ranked_by: row?.ranked_by === "sales" || row?.ranked_by === "engagement" ? row.ranked_by : null,
        views_90d: views,
        sellable,
        orders_90d: orders,
        best_seller_items: items,
        products_with_lists: num(neighbors.products_with_lists),
        pairs: { co_view: num(pairs.co_view), co_cart: num(pairs.co_cart), co_buy: num(pairs.co_buy) },
        next_tier: nextTier(tier, views, sellable),
        best_sellers: {
            orders_needed: Math.max(0, BEST_SELLERS_MIN_ORDERS - orders),
            items_needed: Math.max(0, BEST_SELLERS_MIN_ITEMS - items),
        },
    };
}

/** Every widget's numbers, the daily series and the data maturity (tenant context required). */
export async function computeRecsWidgetsReport(range: DayRange): Promise<RecsWidgetsReport> {
    const trx = currentTrx();
    const tenant = String(currentTenantId());
    const window = [tenant, range.from, range.to];
    const totals = await trx.rawQuery<{ rows: SumsRow[] }>(
        `SELECT ${SUMS_SQL} FROM rec_daily WHERE tenant_id = ? AND day BETWEEN ?::date AND ?::date`,
        [REC_SOURCE.fallback, ...window],
    );
    const perWidget = await trx.rawQuery<{ rows: SumsRow[] }>(
        `SELECT widget, ${SUMS_SQL} FROM rec_daily WHERE tenant_id = ? AND day BETWEEN ?::date AND ?::date
       GROUP BY widget ORDER BY widget`,
        [REC_SOURCE.fallback, ...window],
    );
    const daily = await trx.rawQuery<{
        rows: Array<{
            day: Date | string;
            impressions: string | number;
            clicks: string | number;
            orders_assisted: string | number;
        }>;
    }>(
        `SELECT day, sum(impressions) AS impressions, sum(clicks) AS clicks, sum(orders_assisted) AS orders_assisted
           FROM rec_daily WHERE tenant_id = ? AND day BETWEEN ?::date AND ?::date
       GROUP BY day ORDER BY day`,
        window,
    );
    const widgets = perWidget.rows.flatMap((row): RecsWidgetRow[] => {
        const widget = WIDGET_NAME.get(Number(row.widget));
        if (!widget) return [];
        const t = totalsOf(row);
        const base = t.viewable > 0 ? t.viewable : t.impressions;
        return [
            {
                widget,
                ...t,
                add_rate: base === 0 ? null : t.adds / base,
                fallback_share: t.impressions === 0 ? null : t.fallback_impressions / t.impressions,
            },
        ];
    });
    return {
        range,
        totals: totalsOf(totals.rows[0] ?? {}),
        widgets,
        daily: daily.rows.map((row) => ({
            day: dayOf(row.day),
            impressions: num(row.impressions),
            clicks: num(row.clicks),
            orders_assisted: num(row.orders_assisted),
        })),
        maturity: await loadRecsMaturity(),
    };
}

/** One recommended product's clicks and adds over the window. */
export interface RecsTopProduct {
    product_id: number;
    name: string | null;
    clicks: number;
    adds: number;
}

/** How many products the "most clicked" list holds. */
export const TOP_PRODUCTS_LIMIT = 10;

/**
 * The most clicked recommended products over a window of Tehran days (clicks and adds are kept 90
 * days, §5.5, so an older window shows what is left). A deleted product keeps its row with no name.
 */
export async function computeRecsTopProducts(range: DayRange, locale: string): Promise<RecsTopProduct[]> {
    const tenant = String(currentTenantId());
    const result = await currentTrx().rawQuery<{
        rows: Array<{ product_id: string | number; name: string | null; clicks: string | number; adds: string | number }>;
    }>(
        `WITH counted AS (
             SELECT product_id,
                    count(*) FILTER (WHERE kind = ${REC_EVENT_KIND.click}) AS clicks,
                    count(*) FILTER (WHERE kind = ${REC_EVENT_KIND.add}) AS adds
               FROM rec_events
              WHERE tenant_id = ? AND (occurred_at AT TIME ZONE '${AUDIENCE_TZ}')::date BETWEEN ?::date AND ?::date
           GROUP BY product_id
         )
         SELECT c.product_id, c.clicks, c.adds,
                (SELECT t.name FROM product_translations t
                  WHERE t.tenant_id = ? AND t.product_id = c.product_id
               ORDER BY (t.locale = ?) DESC, (t.locale = 'fa') DESC, t.locale LIMIT 1) AS name
           FROM counted c
          WHERE c.clicks > 0
       ORDER BY c.clicks DESC, c.adds DESC, c.product_id
          LIMIT ${TOP_PRODUCTS_LIMIT}`,
        [tenant, range.from, range.to, tenant, locale],
    );
    return result.rows.map((row) => ({
        product_id: Number(row.product_id),
        name: row.name,
        clicks: num(row.clicks),
        adds: num(row.adds),
    }));
}
