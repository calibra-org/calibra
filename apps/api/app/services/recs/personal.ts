import cache from "@adonisjs/cache/services/main";
import { randomUUID } from "node:crypto";

import { CacheKeys, CacheTags } from "#services/cache_keys";
import {
    DEAL_ENDS_AT_SQL,
    DEAL_POSITION_SQL,
    HAS_LIVE_DEAL_SQL,
    LIVE_DEAL_SQL,
    ON_SALE_SQL,
    SALE_ACTIVE_SQL,
} from "#services/merchandising/catalog_sql";
import { readMerchandisingSettings } from "#services/merchandising/merchandising_settings";
import { NEIGHBOR_KIND } from "#services/recs/blend";
import type { RecReason, RecRequestWidget } from "#services/recs/codes";
import { type DealsForYouResult, type PoolItem, rankDealsForYou } from "#services/recs/deals_for_you";
import { loadCardHeadlines } from "#services/recs/merchant_controls";
import {
    CARD_PURCHASE_DAYS,
    CARD_TILES,
    categoriesOf,
    childrenOf,
    dominantSeed,
    keepShoppingProducts,
    neighborRelevance,
    rankCardCategories,
    rankPickProducts,
    RELATED_MIN,
    RELATED_SEEDS,
    scoreRelatedViewed,
    subcategoryTiles,
} from "#services/recs/personal_widgets";
import { SALE_STATUSES } from "#services/recs/popularity";
import {
    type CategoryFacts,
    categoryAffinity,
    MAX_SEEDS,
    productAffinity,
    type Seed,
    withAncestors,
} from "#services/recs/profile";
import { loadHonestDiscounts } from "#services/recs/reference_price";
import {
    inExcludedCategory,
    loadCandidateFacts,
    loadMerchantExclusions,
    type MerchantExclusions,
    merchantExclusionReason,
    rerank,
} from "#services/recs/rerank";
import { assignVisitorArm, isPersonalizationActive, type RecVariant } from "#services/recs/rollout";
import { productCards } from "#services/shopper_context";
import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * The batched personal endpoint's engine (`POST /storefront/recs/personal`, `docs/recommendations.md`
 * §4.8, §4.9, §6.6–6.8, D8, D9, D13). One request per page carries the browser's viewed list (guests)
 * or reads the member's history, scores every personal widget the page holds and answers the cards:
 *
 * - `deals_for_you` (W8): the deals band's personal order, now with the neighbour term nbr(d).
 * - `offer_cards` (W5, W6 and the W8 card, D13): the home's 2×2 offer cards in personal mode. The
 *   visitor's top card-level categories by smoothed affinity; the first may be "Keep shopping for"
 *   (2+ viewed, not bought, in 14 days), one card may be "Deals for you" when the page's band is not
 *   personal for this visitor, and the rest are "{category} picks for you" with sub-category or
 *   product tiles. Leftover slots stay the shop's own cards (the storefront fills them).
 * - `related_viewed` (W9): the newest 5 views' similar lists, recency-weighted; the single-seed title
 *   when one view carries the list.
 *
 * Shared rules: a product shows in at most one personal section (page-level dedupe, in this order;
 * the page's recently viewed rail keeps its full list and the others skip what it shows, except W8's
 * price drops and the keep-shopping card, whose point is the viewed items); "not interested" items
 * are neither seeds nor candidates; cart items and 60-day purchases never appear.
 *
 * - **Live?** The shop's switch (default on, D-Q3) and the platform rollout decide; when off nothing
 *   is scored and every widget keeps its public fallback.
 * - **Arm.** 10% of visitors are held out (`assignVisitorArm`). Scoring still runs for them, so
 *   `eligible` means the same in both arms (§7.2); a holdout visitor gets the fallback.
 * - **Never stored.** Seeds come from the body (guests) or the member's own tables; nothing about the
 *   visitor is written here. Impressions and clicks arrive later through the signed beacon.
 */

/** How many items each widget may ask for (its public fallback's bounds). */
export const WIDGET_COUNT: Record<RecRequestWidget, { min: number; max: number }> = {
    deals_for_you: { min: 4, max: 16 },
    related_viewed: { min: 6, max: 24 },
    offer_cards: { min: 1, max: 4 },
};
/** The band's pool is capped (§4.8: at most 500, best quality first). */
export const POOL_LIMIT = 500;
/** Purchases exclude an item for this long (§4.8). */
export const PURCHASE_EXCLUSION_DAYS = 60;
/** nbr(d) reads the similar lists of this many of the newest views. */
export const NEIGHBOR_SEEDS = 10;
/** A picks card reads this many of the category's most popular products. */
export const PICK_CANDIDATES = 40;

const DAY_MS = 86_400_000;

export interface PersonalWidgetRequest {
    key: RecRequestWidget;
    /** How many items (or cards, for `offer_cards`) the widget's public fallback shows. */
    count: number;
    /** `offer_cards`: may the first card be "Keep shopping for" (default on). */
    keepShopping?: boolean;
    /** `offer_cards`: may one card be "Deals for you" (default on). */
    dealsCard?: boolean;
}

export interface PersonalRequest {
    visitorId: string | null;
    noTracking: boolean;
    customerId: number | null;
    widgets: PersonalWidgetRequest[];
    /** The browser's list (guests): product id and the time of the last view, newest first. */
    viewed: Array<{ id: number; at: Date }>;
    /** Product ids in the shopper's cart (the client's own copy). */
    cart: number[];
    /** The device's own purchases (guests), used only to exclude. */
    purchased: number[];
    /** "Not interested" (the device's list): never a seed, never shown (§8.2). */
    notInterested: number[];
    /** How many of the newest viewed items the page's "recently viewed" rail shows. */
    shownRecent: number;
    locale: string;
    now: Date;
}

export interface PersonalItem {
    product: Record<string, unknown>;
    reasons: RecReason[];
    category_id: number | null;
}

export interface CategoryLabel {
    id: number;
    name: string;
    slug: string | null;
}

/** One personal offer card (§3.4 W5, W6, W8 card): product tiles, or sub-category tiles with a photo each. */
export interface PersonalCard {
    kind: "keep_shopping" | "picks" | "deals";
    category: CategoryLabel | null;
    /** The merchant's card headline for this category (picks cards only, §6.10), else `null`: the default title. */
    headline: string | null;
    items: PersonalItem[];
    categories: Array<{ category: CategoryLabel; product: Record<string, unknown> }>;
}

export interface PersonalWidget {
    key: RecRequestWidget;
    personal: boolean;
    source: "personal" | "fallback";
    items: PersonalItem[];
    /** `offer_cards` only. */
    cards?: PersonalCard[];
    /** `related_viewed` only: the one view behind the list ("Because you viewed X"), else `null`. */
    seed?: { id: number; name: string | null } | null;
}

export interface PersonalResponse {
    request_id: string;
    active: boolean;
    variant: RecVariant | null;
    analyzed: boolean;
    eligible: boolean;
    widgets: PersonalWidget[];
}

interface CachedPoolItem extends Omit<PoolItem, "startedAt" | "endsAt"> {
    startedAt: string | null;
    endsAt: string | null;
}

interface CachedPool {
    curated: boolean;
    items: CachedPoolItem[];
}

interface CachedFacts {
    parents: Array<[number, number | null]>;
    ownSellable: Array<[number, number]>;
    productShare: Array<[number, number]>;
    viewShare: Array<[number, number]> | null;
}

const SELLABLE_SQL =
    "products.status = 'publish' AND products.deleted_at IS NULL AND products.stock_status IN ('instock', 'onbackorder') AND products.current_price > 0";

const num = (value: string | number | null | undefined): number => (value === null || value === undefined ? 0 : Number(value));

/**
 * The deals band's pool (curated deals, else the automatic on-sale fallback) with the scoring
 * features; `scope: "all"` is every live discount (curated deals and sale prices), the 2×2 deals
 * card's pool (§3.4 W8).
 */
async function buildDealPool(fallbackEnabled: boolean, scope: "band" | "all" = "band"): Promise<CachedPool> {
    const trx = currentTrx();
    const tenant = String(currentTenantId());
    if (scope === "all") {
        return readPool(
            false,
            ON_SALE_SQL,
            "products.id ASC",
            `COALESCE(${DEAL_ENDS_AT_SQL}, CASE WHEN products.sale_ends_at > now() THEN products.sale_ends_at END)`,
            true,
        );
    }
    const curatedRow = await trx.rawQuery<{ rows: Array<{ n: string | number }> }>(
        `SELECT count(*) AS n FROM products WHERE products.tenant_id = ? AND products.status = 'publish' AND products.deleted_at IS NULL AND ${HAS_LIVE_DEAL_SQL}`,
        [tenant],
    );
    const curated = num(curatedRow.rows[0]?.n) > 0;
    if (!curated && !fallbackEnabled) return { curated: false, items: [] };
    const predicate = curated ? HAS_LIVE_DEAL_SQL : SALE_ACTIVE_SQL;
    const order = curated
        ? `${DEAL_POSITION_SQL} ASC NULLS LAST, ${DEAL_ENDS_AT_SQL} ASC NULLS LAST, products.id ASC`
        : "products.sale_ends_at ASC NULLS LAST, products.id ASC";
    const endsAt = curated ? DEAL_ENDS_AT_SQL : "CASE WHEN products.sale_ends_at > now() THEN products.sale_ends_at END";
    return readPool(curated, predicate, order, endsAt, curated);
}

async function readPool(
    curated: boolean,
    predicate: string,
    order: string,
    endsAt: string,
    withCaps: boolean,
): Promise<CachedPool> {
    const trx = currentTrx();
    const tenant = String(currentTenantId());
    const rows = await trx.rawQuery<{
        rows: Array<{
            id: string | number;
            price: string | number;
            categories: Array<string | number> | null;
            brand_id: string | number | null;
            pop: string | number | null;
            ends_at: Date | string | null;
            cap_left: string | number | null;
        }>;
    }>(
        `SELECT products.id, products.current_price AS price,
                (SELECT array_agg(l.category_id ORDER BY l.category_id) FROM product_category_links l WHERE l.product_id = products.id) AS categories,
                (SELECT min(b.brand_id) FROM product_brand_links b WHERE b.product_id = products.id) AS brand_id,
                st.pop,
                ${endsAt} AS ends_at,
                ${
                    withCaps
                        ? `(SELECT min((d.quantity_cap - d.quantity_sold)::float / d.quantity_cap) FROM deals d WHERE ${LIVE_DEAL_SQL} AND d.quantity_cap > 0)`
                        : "NULL"
                } AS cap_left
           FROM products
      LEFT JOIN product_stats st ON st.tenant_id = products.tenant_id AND st.product_id = products.id
          WHERE products.tenant_id = ? AND ${SELLABLE_SQL} AND ${predicate}
       ORDER BY ${order}
          LIMIT ${POOL_LIMIT}`,
        [tenant],
    );
    const ids = rows.rows.map((row) => Number(row.id));
    const honest = await loadHonestDiscounts(ids);
    return {
        curated,
        items: rows.rows.map((row) => {
            const id = Number(row.id);
            const discount = honest.get(id);
            const ends = row.ends_at === null ? null : new Date(row.ends_at);
            return {
                id,
                categories: (row.categories ?? []).map(Number),
                brandId: row.brand_id === null ? null : Number(row.brand_id),
                price: num(row.price),
                discount: discount?.discount ?? 0,
                qualifies: discount?.qualifies ?? false,
                startedAt: discount?.startedAt ? discount.startedAt.toISOString() : null,
                endsAt: ends ? ends.toISOString() : null,
                capLeft: row.cap_left === null ? null : Math.max(0, Number(row.cap_left)),
                pop: num(row.pop),
            };
        }),
    };
}

/** The cached pool: same freshness and tags as the deals block (every deal or product write busts it). */
export async function loadDealPool(scope: "band" | "all" = "band"): Promise<{ curated: boolean; items: PoolItem[] }> {
    const { dealsFallback } = await readMerchandisingSettings();
    const tenantId = currentTenantId();
    const cached = await cache.getOrSet({
        key: CacheKeys.recs.dealPool(
            tenantId,
            scope === "band" ? { fallback: dealsFallback } : { fallback: dealsFallback, scope },
        ),
        ttl: "60s",
        tags: [CacheTags.merchandisingDeals(tenantId), CacheTags.catalogProducts(tenantId)],
        factory: () => buildDealPool(dealsFallback, scope),
    });
    return {
        curated: cached.curated,
        items: cached.items.map((item) => ({
            ...item,
            startedAt: item.startedAt ? new Date(item.startedAt) : null,
            endsAt: item.endsAt ? new Date(item.endsAt) : null,
        })),
    };
}

async function buildCategoryFacts(): Promise<CachedFacts> {
    const trx = currentTrx();
    const tenant = String(currentTenantId());
    const categories = await trx.rawQuery<{ rows: Array<{ id: string | number; parent_id: string | number | null }> }>(
        "SELECT id, parent_id FROM product_categories WHERE tenant_id = ?",
        [tenant],
    );
    const own = await trx.rawQuery<{ rows: Array<{ category_id: string | number; n: string | number }> }>(
        `SELECT l.category_id, count(*) AS n
           FROM product_category_links l JOIN products ON products.id = l.product_id
          WHERE l.tenant_id = ? AND ${SELLABLE_SQL}
       GROUP BY l.category_id`,
        [tenant],
    );
    /** Each sellable product counted once per category it sits in, directly or through a descendant. */
    const shares = await trx.rawQuery<{
        rows: Array<{ category_id: string | number; products: string | number; views: string | number }>;
    }>(
        `WITH RECURSIVE anc AS (
             SELECT id AS leaf, id AS category FROM product_categories WHERE tenant_id = ?
             UNION
             SELECT anc.leaf, c.parent_id FROM anc JOIN product_categories c ON c.id = anc.category WHERE c.parent_id IS NOT NULL
         ), product_cats AS (
             SELECT DISTINCT l.product_id, anc.category
               FROM product_category_links l JOIN anc ON anc.leaf = l.category_id
               JOIN products ON products.id = l.product_id
              WHERE l.tenant_id = ? AND ${SELLABLE_SQL}
         )
         SELECT pc.category AS category_id, count(*) AS products, COALESCE(sum(st.views_30d), 0) AS views
           FROM product_cats pc
      LEFT JOIN product_stats st ON st.tenant_id = ? AND st.product_id = pc.product_id
       GROUP BY pc.category`,
        [tenant, tenant, tenant],
    );
    const totals = await trx.rawQuery<{ rows: Array<{ products: string | number; views: string | number }> }>(
        `SELECT count(*) AS products, COALESCE(sum(st.views_30d), 0) AS views
           FROM products LEFT JOIN product_stats st ON st.tenant_id = products.tenant_id AND st.product_id = products.id
          WHERE products.tenant_id = ? AND ${SELLABLE_SQL}`,
        [tenant],
    );
    const state = await trx.rawQuery<{ rows: Array<{ tier: number }> }>("SELECT tier FROM rec_shop_state WHERE tenant_id = ?", [
        tenant,
    ]);
    const productTotal = num(totals.rows[0]?.products);
    const viewTotal = num(totals.rows[0]?.views);
    /** T0 shops drop the view share from the prior (§4.7): too few views to describe the shop's mix. */
    const useViews = num(state.rows[0]?.tier) >= 1 && viewTotal > 0;
    return {
        parents: categories.rows.map((row) => [Number(row.id), row.parent_id === null ? null : Number(row.parent_id)]),
        ownSellable: own.rows.map((row) => [Number(row.category_id), num(row.n)]),
        productShare: shares.rows.map((row) => [
            Number(row.category_id),
            productTotal > 0 ? num(row.products) / productTotal : 0,
        ]),
        viewShare: useViews ? shares.rows.map((row) => [Number(row.category_id), num(row.views) / viewTotal]) : null,
    };
}

/** The shop's category facts, cached 10 minutes (busted with the category tree and the catalog). */
export async function loadCategoryFacts(): Promise<CategoryFacts> {
    const tenantId = currentTenantId();
    const cached = await cache.getOrSet({
        key: CacheKeys.recs.categoryFacts(tenantId),
        ttl: "10m",
        tags: [CacheTags.catalogCategories(tenantId), CacheTags.catalogProducts(tenantId)],
        factory: buildCategoryFacts,
    });
    return {
        parents: new Map(cached.parents),
        ownSellable: new Map(cached.ownSellable),
        productShare: new Map(cached.productShare),
        viewShare: cached.viewShare ? new Map(cached.viewShare) : null,
    };
}

interface MemberHistory {
    seeds: Seed[];
    viewedAt: Map<number, Date>;
    purchased: Set<number>;
}

/** A member's seeds in one round trip: views (newest 50), wishlist, active alerts, purchases (12 months). */
async function loadMemberHistory(customerId: number, now: Date): Promise<MemberHistory> {
    const tenant = String(currentTenantId());
    const rows = await currentTrx().rawQuery<{ rows: Array<{ kind: string; product_id: string | number; at: Date | string }> }>(
        `(SELECT 'view' AS kind, product_id, viewed_at AS at FROM recently_viewed_products
           WHERE tenant_id = ? AND customer_id = ? ORDER BY viewed_at DESC LIMIT 50)
         UNION ALL
         (SELECT 'wishlist', wi.product_id, wi.created_at FROM wishlist_items wi JOIN wishlists w ON w.id = wi.wishlist_id
           WHERE wi.tenant_id = ? AND w.customer_id = ? ORDER BY wi.created_at DESC LIMIT 50)
         UNION ALL
         (SELECT 'alert', product_id, created_at FROM product_alerts
           WHERE tenant_id = ? AND customer_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 50)
         UNION ALL
         (SELECT 'purchase', li.product_id, o.created_at FROM order_line_items li JOIN orders o ON o.id = li.order_id
           WHERE o.tenant_id = ? AND o.customer_id = ? AND li.product_id IS NOT NULL AND o.deleted_at IS NULL
             AND o.status::text IN (${SALE_STATUSES.map(() => "?").join(", ")})
             AND o.created_at >= ?::timestamptz - interval '365 days'
           ORDER BY o.created_at DESC LIMIT 100)`,
        [tenant, customerId, tenant, customerId, tenant, customerId, tenant, customerId, ...SALE_STATUSES, now],
    );
    const seeds: Seed[] = [];
    const viewedAt = new Map<number, Date>();
    const purchased = new Set<number>();
    for (const row of rows.rows) {
        const productId = Number(row.product_id);
        const at = new Date(row.at);
        const kind = row.kind as Seed["kind"];
        seeds.push({ productId, kind, at });
        if (kind === "view" && !viewedAt.has(productId)) viewedAt.set(productId, at);
        if (kind === "purchase" && now.getTime() - at.getTime() <= PURCHASE_EXCLUSION_DAYS * DAY_MS) purchased.add(productId);
    }
    return { seeds, viewedAt, purchased };
}

/** The shop's categories of each product (unknown or foreign ids are left out: RLS + the tenant filter). */
async function loadProductCategories(ids: number[]): Promise<Map<number, number[]>> {
    const result = new Map<number, number[]>();
    if (ids.length === 0) return result;
    const rows = await currentTrx().rawQuery<{ rows: Array<{ id: string | number; categories: Array<string | number> | null }> }>(
        `SELECT p.id, (SELECT array_agg(l.category_id) FROM product_category_links l WHERE l.product_id = p.id) AS categories
           FROM products p WHERE p.tenant_id = ? AND p.id = ANY(?::bigint[]) AND p.deleted_at IS NULL`,
        [String(currentTenantId()), ids],
    );
    for (const row of rows.rows) result.set(Number(row.id), (row.categories ?? []).map(Number));
    return result;
}

/** Each viewed product's effective price when the shopper last saw it (price history; unknown before it starts). */
async function loadPriceAtView(viewed: Map<number, Date>): Promise<Map<number, number | null>> {
    const result = new Map<number, number | null>();
    if (viewed.size === 0) return result;
    const ids = [...viewed.keys()];
    const rows = await currentTrx().rawQuery<{ rows: Array<{ id: string | number; price: string | number | null }> }>(
        `SELECT s.id, (SELECT h.effective_price FROM product_price_changes h
                        WHERE h.tenant_id = ? AND h.product_id = s.id AND h.changed_at <= s.at
                        ORDER BY h.changed_at DESC LIMIT 1) AS price
           FROM unnest(?::bigint[], ?::timestamptz[]) AS s(id, at)`,
        [String(currentTenantId()), ids, ids.map((id) => viewed.get(id)!.toISOString())] as never,
    );
    for (const row of rows.rows) result.set(Number(row.id), row.price === null ? null : Number(row.price));
    return result;
}

/** The stored "similar" lists of some products (one statement), in list order. */
async function loadSimilarLists(ids: number[]): Promise<Map<number, number[]>> {
    const result = new Map<number, number[]>();
    if (ids.length === 0) return result;
    const rows = await currentTrx().rawQuery<{
        rows: Array<{ product_id: string | number; neighbor_ids: Array<string | number> }>;
    }>(
        "SELECT product_id, neighbor_ids FROM product_neighbors WHERE tenant_id = ? AND kind = ? AND product_id = ANY(?::bigint[])",
        [String(currentTenantId()), NEIGHBOR_KIND.similar, ids],
    );
    for (const row of rows.rows) result.set(Number(row.product_id), row.neighbor_ids.map(Number));
    return result;
}

/** A category's (and its descendants') most popular sellable products, with whether each is on sale. */
async function loadCategoryCandidates(categoryIds: number[]): Promise<Array<{ id: number; pop: number; onSale: boolean }>> {
    if (categoryIds.length === 0) return [];
    const rows = await currentTrx().rawQuery<{
        rows: Array<{ id: string | number; pop: number | null; on_sale: boolean }>;
    }>(
        `SELECT products.id, st.pop, ${ON_SALE_SQL} AS on_sale
           FROM products
      LEFT JOIN product_stats st ON st.tenant_id = products.tenant_id AND st.product_id = products.id
          WHERE products.tenant_id = ? AND ${SELLABLE_SQL}
            AND EXISTS (SELECT 1 FROM product_category_links l WHERE l.product_id = products.id AND l.category_id = ANY(?::bigint[]))
       ORDER BY st.popularity_rank ASC NULLS LAST, products.review_count DESC, products.id
          LIMIT ${PICK_CANDIDATES}`,
        [String(currentTenantId()), categoryIds],
    );
    return rows.rows.map((row) => ({ id: Number(row.id), pop: Number(row.pop ?? 0), onSale: row.on_sale === true }));
}

/** Each category's most popular sellable product in its own listing (a sub-category tile's photo). */
async function loadTopProductPerCategory(categoryIds: number[], skip: ReadonlySet<number>): Promise<Map<number, number>> {
    const result = new Map<number, number>();
    if (categoryIds.length === 0) return result;
    const rows = await currentTrx().rawQuery<{ rows: Array<{ category_id: string | number; id: string | number }> }>(
        `SELECT DISTINCT ON (l.category_id) l.category_id, products.id
           FROM product_category_links l
           JOIN products ON products.id = l.product_id
      LEFT JOIN product_stats st ON st.tenant_id = products.tenant_id AND st.product_id = products.id
          WHERE l.tenant_id = ? AND l.category_id = ANY(?::bigint[]) AND ${SELLABLE_SQL}
            AND NOT (products.id = ANY(?::bigint[]))
       ORDER BY l.category_id, st.popularity_rank ASC NULLS LAST, products.review_count DESC, products.id`,
        [String(currentTenantId()), categoryIds, [...skip]],
    );
    for (const row of rows.rows) result.set(Number(row.category_id), Number(row.id));
    return result;
}

/** Category names and slugs in the shopper's locale (else any translation). */
async function loadCategoryLabels(ids: number[], locale: string): Promise<Map<number, CategoryLabel>> {
    const result = new Map<number, CategoryLabel>();
    if (ids.length === 0) return result;
    const rows = await currentTrx().rawQuery<{
        rows: Array<{ category_id: string | number; name: string; slug: string | null }>;
    }>(
        `SELECT DISTINCT ON (t.category_id) t.category_id, t.name, t.slug
           FROM product_category_translations t
          WHERE t.tenant_id = ? AND t.category_id = ANY(?::bigint[])
       ORDER BY t.category_id, (t.locale = ?) DESC, (t.locale = 'fa') DESC, t.locale`,
        [String(currentTenantId()), ids, locale],
    );
    for (const row of rows.rows) {
        result.set(Number(row.category_id), { id: Number(row.category_id), name: row.name, slug: row.slug });
    }
    return result;
}

function fallbackWidgets(widgets: PersonalRequest["widgets"]): PersonalWidget[] {
    return widgets.map((widget) => ({ key: widget.key, personal: false, source: "fallback", items: [] }));
}

/** The answer when personal mode is not live (switched off, outside the rollout, or no shop). */
export function inactiveResponse(widgets: PersonalRequest["widgets"]): PersonalResponse {
    return {
        request_id: randomUUID(),
        active: false,
        variant: null,
        analyzed: false,
        eligible: false,
        widgets: fallbackWidgets(widgets),
    };
}

/** A widget's count clamped to its bounds. */
export function widgetCount(widget: PersonalWidgetRequest): number {
    const bounds = WIDGET_COUNT[widget.key];
    return Math.min(bounds.max, Math.max(bounds.min, Math.round(widget.count)));
}

interface RankedItem {
    id: number;
    reasons: RecReason[];
    categoryId: number | null;
}

interface PlannedCard {
    kind: PersonalCard["kind"];
    categoryId: number | null;
    items: RankedItem[];
    /** Sub-category tiles: child category → the product whose photo it shows. */
    subcategories: Array<{ categoryId: number; productId: number }>;
}

interface Computed {
    personal: boolean;
    items: RankedItem[];
    cards?: PlannedCard[];
    seedId?: number | null;
}

/** The page's shared state while widgets are scored in order (seeds, exclusions, the dedupe set). */
interface PageState {
    request: PersonalRequest;
    facts: CategoryFacts;
    affinity: ReturnType<typeof categoryAffinity>;
    productCategories: Map<number, number[]>;
    viewedAt: Map<number, Date>;
    recentOrder: number[];
    lists: Map<number, number[]>;
    neighbor: Map<number, number>;
    cart: Set<number>;
    purchased: Set<number>;
    purchasedRecent: Set<number>;
    notInterested: Set<number>;
    shownByRecent: Set<number>;
    /** Products already shown by a personal section of this page. */
    shown: Set<number>;
    exclusions: MerchantExclusions;
}

async function dealsForYou(state: PageState, count: number, scope: "band" | "all"): Promise<DealsForYouResult> {
    const pool = await loadDealPool(scope);
    for (const item of pool.items) state.productCategories.set(item.id, item.categories);
    const poolIds = new Set(pool.items.map((item) => item.id));
    const viewedInPool = new Map([...state.viewedAt].filter(([id]) => poolIds.has(id)));
    const priceAtView = await loadPriceAtView(viewedInPool);
    const excluded = new Set([...state.cart, ...state.purchased, ...state.notInterested]);
    /** The merchant's exclusions (§6.10) hold for the personal order too; the public band is the merchant's own choice. */
    for (const item of pool.items) {
        if (merchantExclusionReason(item, state.exclusions, state.facts.parents) !== null) excluded.add(item.id);
    }
    /** The card skips what other personal sections show; W4's items stay (their price drops are the news, §4.9 step 5). */
    if (scope === "all") for (const id of state.shown) if (!state.shownByRecent.has(id)) excluded.add(id);
    return rankDealsForYou({
        pool: pool.items,
        curated: pool.curated,
        viewedAt: viewedInPool,
        priceAtView,
        affinity: new Map(
            pool.items.map((item) => [item.id, productAffinity(item.categories, state.affinity, state.facts.parents)]),
        ),
        neighbor: state.neighbor,
        parents: state.facts.parents,
        excluded,
        shownByRecent: state.shownByRecent,
        count,
        now: state.request.now,
    });
}

/** Filter candidates through the re-ranking layer, keeping their order (cards). */
async function filterInOrder(state: PageState, ids: number[], count: number, options: { dedupe: boolean }): Promise<number[]> {
    const facts = await loadCandidateFacts(ids);
    return rerank(
        ids.map((id, index) => ({ id, score: ids.length - index })),
        {
            facts,
            parents: state.facts.parents,
            count,
            cart: state.cart,
            purchased: options.dedupe ? state.purchased : undefined,
            notInterested: state.notInterested,
            shown: options.dedupe ? state.shown : undefined,
            exclusions: state.exclusions,
            diversity: false,
        },
    ).ids;
}

async function offerCards(state: PageState, widget: PersonalWidgetRequest, bandPersonal: boolean): Promise<Computed> {
    const max = widgetCount(widget);
    const { facts, affinity, request } = state;
    const boughtIn = categoriesOf(state.purchasedRecent, state.productCategories, facts.parents);
    /** A category the merchant excluded (or one under it) never gets a card or a tile (§6.10). */
    const allowedCategory = (id: number) => !inExcludedCategory([id], state.exclusions.categoryIds, facts.parents);
    const categories = rankCardCategories(affinity, facts, boughtIn, max).filter(allowedCategory);
    const cards: PlannedCard[] = [];
    let used: number | null = null;

    /** 1. Keep shopping (W5): only the top category, from what the visitor viewed there and did not buy. */
    const top = categories[0];
    if (widget.keepShopping !== false && top !== undefined) {
        const viewed = [...state.viewedAt].map(([id, at]) => ({ id, at }));
        const ids = keepShoppingProducts(top, viewed, state.productCategories, facts.parents, state.purchased, request.now);
        if (ids) {
            const kept = await filterInOrder(state, ids, CARD_TILES, { dedupe: false });
            const viewedIds = new Set(ids);
            const nbr = [...neighborRelevance(ids, state.lists)]
                .filter(([id]) => !viewedIds.has(id))
                .sort((a, b) => b[1] - a[1] || a[0] - b[0])
                .map(([id]) => id);
            const extra = await filterInOrder(
                state,
                nbr.filter((id) => !kept.includes(id)),
                CARD_TILES - kept.length,
                { dedupe: true },
            );
            const tiles = [...kept, ...extra];
            if (tiles.length >= CARD_TILES) {
                cards.push({
                    kind: "keep_shopping",
                    categoryId: top,
                    items: tiles.map((id) => ({
                        id,
                        reasons: viewedIds.has(id) ? ["viewed"] : ["related"],
                        categoryId: top,
                    })),
                    subcategories: [],
                });
                used = top;
                for (const id of tiles) state.shown.add(id);
            }
        }
    }

    /** 2. The deals card (W8): at most one per page, never next to a personal deals band. */
    if (widget.dealsCard !== false && !bandPersonal && cards.length < max) {
        const result = await dealsForYou(state, CARD_TILES, "all");
        const relevant = result.items.filter((item) => item.relevant).slice(0, CARD_TILES);
        if (result.personal && relevant.length >= CARD_TILES) {
            cards.push({
                kind: "deals",
                categoryId: null,
                items: relevant.map((item) => ({ id: item.id, reasons: item.reasons, categoryId: item.categoryId })),
                subcategories: [],
            });
            for (const item of relevant) state.shown.add(item.id);
        }
    }

    /** 3. Picks (W6): sub-category tiles when the category has 4 qualifying children, else product tiles. */
    const children = new Map([...childrenOf(facts.parents)].map(([id, list]) => [id, list.filter(allowedCategory)]));
    for (const categoryId of categories) {
        if (cards.length >= max) break;
        if (categoryId === used) continue;
        const subs = subcategoryTiles(categoryId, children, facts, affinity);
        if (subs) {
            const photos = await loadTopProductPerCategory(subs, new Set([...state.shown, ...state.exclusions.productIds]));
            const usable = subs.filter((id) => photos.has(id));
            if (usable.length >= CARD_TILES) {
                cards.push({
                    kind: "picks",
                    categoryId,
                    items: [],
                    subcategories: usable.map((id) => ({ categoryId: id, productId: photos.get(id)! })),
                });
                continue;
            }
        }
        const descendants = [...facts.parents.keys()].filter((id) => withAncestors(id, facts.parents).includes(categoryId));
        const candidates = await loadCategoryCandidates(descendants);
        const allowed = new Set(
            await filterInOrder(
                state,
                candidates.map((candidate) => candidate.id),
                candidates.length,
                { dedupe: true },
            ),
        );
        const tiles = rankPickProducts(
            candidates.filter((candidate) => allowed.has(candidate.id)),
            state.neighbor,
        );
        if (tiles.length < CARD_TILES) continue;
        cards.push({
            kind: "picks",
            categoryId,
            items: tiles.map((id) => ({
                id,
                reasons: (state.neighbor.get(id) ?? 0) > 0 ? ["related"] : ["in_category"],
                categoryId,
            })),
            subcategories: [],
        });
        for (const id of tiles) state.shown.add(id);
    }
    return { personal: cards.length > 0, items: [], cards };
}

async function relatedViewed(state: PageState, widget: PersonalWidgetRequest): Promise<Computed> {
    const count = widgetCount(widget);
    const seeds = state.recentOrder.slice(0, RELATED_SEEDS);
    const candidates = scoreRelatedViewed(seeds, state.lists);
    const facts = await loadCandidateFacts(candidates.map((candidate) => candidate.id));
    const result = rerank(
        candidates.map((candidate) => ({ id: candidate.id, score: candidate.score })),
        {
            facts,
            parents: state.facts.parents,
            count,
            minCount: RELATED_MIN,
            anchors: new Set(seeds),
            cart: state.cart,
            purchased: state.purchased,
            notInterested: state.notInterested,
            shown: state.shown,
            exclusions: state.exclusions,
        },
    );
    if (!result.enough) return { personal: false, items: [] };
    for (const id of result.ids) state.shown.add(id);
    return {
        personal: true,
        items: result.ids.map((id) => ({ id, reasons: ["related"], categoryId: null })),
        seedId: dominantSeed(result.ids, candidates),
    };
}

/** Answer one page's personal widgets (tenant context required). */
export async function personalRecs(request: PersonalRequest): Promise<PersonalResponse> {
    if (!(await isPersonalizationActive())) return inactiveResponse(request.widgets);
    const requestId = randomUUID();
    const arm = assignVisitorArm({ visitorId: request.visitorId, noTracking: request.noTracking });
    const base = { request_id: requestId, active: true, variant: arm.variant, analyzed: arm.analyzed };

    const { now } = request;
    const notInterested = new Set(request.notInterested);
    let seeds: Seed[];
    let viewedAt: Map<number, Date>;
    let purchased: Set<number>;
    let purchasedRecent: Set<number>;
    if (request.customerId !== null) {
        const history = await loadMemberHistory(request.customerId, now);
        seeds = history.seeds;
        viewedAt = history.viewedAt;
        purchased = history.purchased;
        purchasedRecent = new Set(
            history.seeds
                .filter(
                    (seed) =>
                        seed.kind === "purchase" && seed.at && now.getTime() - seed.at.getTime() <= CARD_PURCHASE_DAYS * DAY_MS,
                )
                .map((seed) => seed.productId),
        );
    } else {
        viewedAt = new Map();
        for (const entry of request.viewed) if (!viewedAt.has(entry.id)) viewedAt.set(entry.id, entry.at);
        seeds = [...viewedAt].map(([productId, at]) => ({ productId, kind: "view" as const, at }));
        purchased = new Set(request.purchased);
        purchasedRecent = purchased;
    }
    /** "Not interested" items are never used for recommendations (§8.2). */
    for (const id of notInterested) viewedAt.delete(id);
    seeds = seeds.filter((seed) => !notInterested.has(seed.productId));
    const recentOrder = [...viewedAt].sort((a, b) => b[1].getTime() - a[1].getTime()).map(([id]) => id);
    const cart = new Set(request.cart);
    for (const id of cart) if (!notInterested.has(id)) seeds.push({ productId: id, kind: "cart", at: null });
    seeds = seeds.slice(0, MAX_SEEDS + cart.size);

    if (seeds.length === 0) return { ...base, eligible: false, widgets: fallbackWidgets(request.widgets) };

    const nbrSeeds = recentOrder.slice(0, NEIGHBOR_SEEDS);
    const [facts, exclusions, lists] = await Promise.all([
        loadCategoryFacts(),
        loadMerchantExclusions(),
        loadSimilarLists(nbrSeeds),
    ]);
    const seedIds = [...new Set([...seeds.map((seed) => seed.productId), ...purchasedRecent])];
    const productCategories = await loadProductCategories(seedIds);
    /** Seeds must be this shop's products: anything the shop does not know is dropped. */
    const known = seeds.filter((seed) => productCategories.has(seed.productId));
    const state: PageState = {
        request,
        facts,
        affinity: categoryAffinity(known, productCategories, facts, now),
        productCategories,
        viewedAt,
        recentOrder,
        lists,
        neighbor: neighborRelevance(nbrSeeds, lists),
        cart,
        purchased,
        purchasedRecent,
        notInterested,
        shownByRecent: new Set(recentOrder.slice(0, Math.max(0, request.shownRecent))),
        shown: new Set(recentOrder.slice(0, Math.max(0, request.shownRecent))),
        exclusions,
    };

    /** Scored in page-dedupe order: the deals band, the offer cards, then W9. */
    const computed = new Map<RecRequestWidget, Computed>();
    let bandPersonal = false;
    const band = request.widgets.find((widget) => widget.key === "deals_for_you");
    if (band) {
        const result = await dealsForYou(state, widgetCount(band), "band");
        bandPersonal = result.personal;
        computed.set("deals_for_you", {
            personal: result.personal,
            items: result.items.map((item) => ({ id: item.id, reasons: item.reasons, categoryId: item.categoryId })),
        });
        if (result.personal) for (const item of result.items) state.shown.add(item.id);
    }
    const cardsWidget = request.widgets.find((widget) => widget.key === "offer_cards");
    if (cardsWidget) computed.set("offer_cards", await offerCards(state, cardsWidget, bandPersonal));
    const relatedWidget = request.widgets.find((widget) => widget.key === "related_viewed");
    if (relatedWidget) computed.set("related_viewed", await relatedViewed(state, relatedWidget));

    const eligible = [...computed.values()].some((entry) => entry.personal);
    const showPersonal = eligible && arm.variant === "treatment";
    if (!showPersonal) return { ...base, eligible, widgets: fallbackWidgets(request.widgets) };

    /** One hydration for every card the page shows (and the single-seed title's product). */
    const productIds = new Set<number>();
    const categoryIds = new Set<number>();
    for (const entry of computed.values()) {
        if (!entry.personal) continue;
        for (const item of entry.items) productIds.add(item.id);
        if (entry.seedId) productIds.add(entry.seedId);
        for (const card of entry.cards ?? []) {
            if (card.categoryId !== null) categoryIds.add(card.categoryId);
            for (const item of card.items) productIds.add(item.id);
            for (const sub of card.subcategories) {
                productIds.add(sub.productId);
                categoryIds.add(sub.categoryId);
            }
        }
    }
    const pickCategories = [...computed.values()].flatMap((entry) =>
        entry.personal ? (entry.cards ?? []).filter((card) => card.kind === "picks" && card.categoryId !== null) : [],
    );
    const [hydrated, labels, headlines] = await Promise.all([
        productCards([...productIds], request.locale),
        loadCategoryLabels([...categoryIds], request.locale),
        loadCardHeadlines(
            pickCategories.map((card) => card.categoryId!),
            request.locale,
        ),
    ]);
    const toItems = (items: RankedItem[]): PersonalItem[] =>
        items.flatMap((item) => {
            const product = hydrated.get(item.id);
            return product ? [{ product, reasons: item.reasons, category_id: item.categoryId }] : [];
        });

    const widgets: PersonalWidget[] = request.widgets.map((widget) => {
        const entry = computed.get(widget.key);
        if (!entry?.personal) return { key: widget.key, personal: false, source: "fallback", items: [] };
        const out: PersonalWidget = { key: widget.key, personal: true, source: "personal", items: toItems(entry.items) };
        if (entry.cards) {
            out.cards = entry.cards.flatMap((card): PersonalCard[] => {
                const category = card.categoryId === null ? null : (labels.get(card.categoryId) ?? null);
                if (card.categoryId !== null && !category) return [];
                const items = toItems(card.items);
                const categories = card.subcategories.flatMap((sub) => {
                    const label = labels.get(sub.categoryId);
                    const product = hydrated.get(sub.productId);
                    return label && product ? [{ category: label, product }] : [];
                });
                const tiles = card.subcategories.length > 0 ? categories.length : items.length;
                const headline =
                    card.kind === "picks" && card.categoryId !== null ? (headlines.get(card.categoryId) ?? null) : null;
                return tiles >= CARD_TILES ? [{ kind: card.kind, category, headline, items, categories }] : [];
            });
            if (out.cards.length === 0) return { key: widget.key, personal: false, source: "fallback", items: [] };
        }
        if (entry.seedId !== undefined) {
            const seed = entry.seedId === null ? null : hydrated.get(entry.seedId);
            out.seed = seed ? { id: entry.seedId!, name: (seed.name as string | null | undefined) ?? null } : null;
        }
        return out;
    });
    return { ...base, eligible, widgets };
}
