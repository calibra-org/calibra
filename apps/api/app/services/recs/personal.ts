import cache from "@adonisjs/cache/services/main";
import { randomUUID } from "node:crypto";

import { CacheKeys, CacheTags } from "#services/cache_keys";
import { resolveCurrencyConfig } from "#services/currency_config_service";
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
import type { RecPage, RecReason, RecRequestWidget } from "#services/recs/codes";
import { type DealsForYouResult, type PoolItem, rankDealsForYou } from "#services/recs/deals_for_you";
import { gateOpen, type Phase2Gates, readPhase2Gates } from "#services/recs/gates";
import { loadCardHeadlines, loadPriceBandSettings } from "#services/recs/merchant_controls";
import {
    brandAffinity,
    mixMatchedPick,
    complementScores,
    mergeAlternately,
    NEXT_ORDER_MIN,
    PICKED_MAX,
    PICKED_MIN,
    PICKED_MIN_EVIDENCE,
    POPULAR_IN_MIN,
    popularOrder,
    priceBandPlan,
    rankShortcuts,
    SHORTCUT_MIN_ITEMS,
    sumRankNormalized,
} from "#services/recs/personal_phase2";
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
    visitorHasEvidence,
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
 * The batched personal endpoint's engine (`POST /storefront/recs/personal`, `docs/recommendations-reference.md`,
 * D8, D9, D13). One request per page carries the browser's viewed list (guests)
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
 * - Phase 2 (only where the data supports it): a "{category} under {price}" card among the offer cards
 *   (W7, the merchant's or the median threshold, never the shopper's price level); `popular_in_categories`
 *   (W10) and `picked_for_you` (W11), personal only once the shop's harness gate is open;
 *   `category_shortcuts` (W19, a category page's chips into child categories and brands);
 *   `next_order` (W13, the order confirmation: complements of what was just bought, else W9).
 *
 * Shared rules: a product shows in at most one personal section (page-level dedupe, in this order;
 * the page's recently viewed rail keeps its full list and the others skip what it shows, except W8's
 * price drops and the keep-shopping card, whose point is the viewed items); "not interested" items
 * are neither seeds nor candidates; cart items and 60-day purchases never appear.
 *
 * - **Live?** The shop's switch (default on, D-Q3) and the platform rollout decide; when off nothing
 *   is scored and every widget keeps its public fallback.
 * - **Arm.** 10% of visitors are held out (`assignVisitorArm`). Scoring still runs for them, so
 *   `eligible` means the same in both arms; a holdout visitor gets the fallback.
 * - **Never stored.** Seeds come from the body (guests) or the member's own tables; nothing about the
 *   visitor is written here. Impressions and clicks arrive later through the signed beacon.
 */

/** How many items each widget may ask for (its public fallback's bounds). */
export const WIDGET_COUNT: Record<RecRequestWidget, { min: number; max: number }> = {
    deals_for_you: { min: 4, max: 16 },
    related_viewed: { min: 6, max: 24 },
    offer_cards: { min: 1, max: 4 },
    popular_in_categories: { min: 6, max: 24 },
    picked_for_you: { min: 8, max: PICKED_MAX },
    category_shortcuts: { min: 1, max: 4 },
    next_order: { min: 4, max: 12 },
};
/** The band's pool is capped (at most 500, best quality first). */
export const POOL_LIMIT = 500;
/** Purchases exclude an item for this long. */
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
    /** `offer_cards`: may one card be "{category} under {price}" (default on, W7). */
    priceBand?: boolean;
    /** `category_shortcuts`: the listing's category (W19). */
    categoryId?: number;
    /** `next_order`: the products just bought (W13; the device's purchase list or the order's lines). */
    anchorIds?: number[];
}

export interface PersonalRequest {
    /** The page asking (default `home`). */
    page?: RecPage;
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
    /** "Not interested" (the device's list): never a seed, never shown. */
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

/** One personal offer card (W5, W6, W7, W8 card): product tiles, or sub-category tiles with a photo each. */
export interface PersonalCard {
    kind: "keep_shopping" | "picks" | "deals" | "price_band";
    /** `price_band` only: the threshold T* in Rial minor units (every tile is at or under it), else `null`. */
    price_max: number | null;
    category: CategoryLabel | null;
    /** The merchant's card headline for this category (picks cards only), else `null`: the default title. */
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
    /** `popular_in_categories` only: the one or two categories the list draws from (the title names them). */
    categories?: CategoryLabel[];
    /** `category_shortcuts` only: the chips, child categories first. */
    chips?: ShortcutChip[];
    /** `next_order` only: what the list is based on (complements of the purchase, or the shopper's views). */
    basis?: "purchase" | "views";
}

/** A W19 chip: an existing filter of the listing (a child category, or a brand inside this category). */
export interface ShortcutChip {
    kind: "category" | "brand";
    id: number;
    name: string;
    slug: string | null;
    /** Sellable products behind the chip (at least 4). */
    count: number;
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
 * card's pool (W8).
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
    /** T0 shops drop the view share from the prior: too few views to describe the shop's mix. */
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
        // oxlint-disable-next-line raayti/orders-listed-scope -- sold statuses only (on hold, processing, completed); an unpaid document order is never in one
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

/** Brand names and slugs in the shopper's locale (else Persian, else any). */
async function loadBrandLabels(ids: number[], locale: string): Promise<Map<number, CategoryLabel>> {
    const result = new Map<number, CategoryLabel>();
    if (ids.length === 0) return result;
    const rows = await currentTrx().rawQuery<{ rows: Array<{ brand_id: string | number; name: string; slug: string | null }> }>(
        `SELECT DISTINCT ON (t.brand_id) t.brand_id, t.name, t.slug
           FROM product_brand_translations t
          WHERE t.tenant_id = ? AND t.brand_id = ANY(?::bigint[])
       ORDER BY t.brand_id, (t.locale = ?) DESC, (t.locale = 'fa') DESC, t.locale`,
        [String(currentTenantId()), ids, locale],
    );
    for (const row of rows.rows) result.set(Number(row.brand_id), { id: Number(row.brand_id), name: row.name, slug: row.slug });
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
    priceMax?: number;
    items: RankedItem[];
    /** Sub-category tiles: child category → the product whose photo it shows. */
    subcategories: Array<{ categoryId: number; productId: number }>;
}

interface Computed {
    personal: boolean;
    items: RankedItem[];
    cards?: PlannedCard[];
    seedId?: number | null;
    categoryIds?: number[];
    chips?: Array<{ kind: "category" | "brand"; id: number; count: number }>;
    basis?: "purchase" | "views";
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
    /** Seeds known to this shop (the profile's input). */
    seeds: Seed[];
    /** The visitor-level gate of W6 / W8: 2+ distinct views, or a cart / wishlist / alert, in 30 days. */
    visitorEvidence: boolean;
    gates: Phase2Gates;
    /** The display currency's minor units per major unit (W7), once read. */
    baseRatio?: number;
}

async function dealsForYou(state: PageState, count: number, scope: "band" | "all"): Promise<DealsForYouResult> {
    const pool = await loadDealPool(scope);
    for (const item of pool.items) state.productCategories.set(item.id, item.categories);
    const poolIds = new Set(pool.items.map((item) => item.id));
    const viewedInPool = new Map([...state.viewedAt].filter(([id]) => poolIds.has(id)));
    const priceAtView = await loadPriceAtView(viewedInPool);
    const excluded = new Set([...state.cart, ...state.purchased, ...state.notInterested]);
    /** The merchant's exclusions hold for the personal order too; the public band is the merchant's own choice. */
    for (const item of pool.items) {
        if (merchantExclusionReason(item, state.exclusions, state.facts.parents) !== null) excluded.add(item.id);
    }
    /** The card skips what other personal sections show; W4's items stay (their price drops are the news). */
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
    /** Every personal card (W5 / W6 / W7 / the W8 card) needs the visitor-level gate. */
    if (!state.visitorEvidence) return { personal: false, items: [], cards: [] };
    const max = widgetCount(widget);
    const { facts, affinity, request } = state;
    const boughtIn = categoriesOf(state.purchasedRecent, state.productCategories, facts.parents);
    /** A category the merchant excluded (or one under it) never gets a card or a tile. */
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

    /**
     * 3. Price band (W7, Phase 2): at most one card per page, for the first category that qualifies
     *    (W6's evidence, a price spread of 2.5×, 6+ products at or under the threshold). The slot
     *    becomes a picks card when no category qualifies.
     */
    let banded = widget.priceBand === false;
    const children = new Map([...childrenOf(facts.parents)].map(([id, list]) => [id, list.filter(allowedCategory)]));
    for (const categoryId of categories) {
        if (cards.length >= max) break;
        if (categoryId === used) continue;
        if (!banded) {
            const band = await priceBandCard(state, categoryId);
            if (band) {
                banded = true;
                cards.push(band);
                for (const item of band.items) state.shown.add(item.id);
                continue;
            }
        }
        /** 4. Picks (W6): sub-category tiles when the category has 4 qualifying children, else product tiles. */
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

/** A category's own-listing sellable products with price, popularity and whether each is on sale (W7). */
async function loadListingProducts(
    categoryId: number,
): Promise<Array<{ id: number; price: number; pop: number; onSale: boolean }>> {
    const rows = await currentTrx().rawQuery<{
        rows: Array<{ id: string | number; price: string | number; pop: number | null; on_sale: boolean }>;
    }>(
        `SELECT products.id, products.current_price AS price, st.pop, ${ON_SALE_SQL} AS on_sale
           FROM product_category_links l
           JOIN products ON products.id = l.product_id
      LEFT JOIN product_stats st ON st.tenant_id = products.tenant_id AND st.product_id = products.id
          WHERE l.tenant_id = ? AND l.category_id = ? AND ${SELLABLE_SQL}
       ORDER BY products.id
          LIMIT 2000`,
        [String(currentTenantId()), categoryId],
    );
    return rows.rows.map((row) => ({
        id: Number(row.id),
        price: num(row.price),
        pop: Number(row.pop ?? 0),
        onSale: row.on_sale === true,
    }));
}

/**
 * W7 for one category: the merchant's threshold or the median, rounded up in the display
 * currency; the tiles are the best 4 at or under it by `0.6 · rank(pop) + 0.4 · nbr`. `null` when the
 * category does not qualify or too few tiles survive the filters.
 */
async function priceBandCard(state: PageState, categoryId: number): Promise<PlannedCard | null> {
    const products = await loadListingProducts(categoryId);
    const settings = (await loadPriceBandSettings([categoryId])).get(categoryId) ?? { threshold: null, enabled: true };
    /** The display currency's ratio, read once per request (a price band may try several categories). */
    state.baseRatio ??= (await resolveCurrencyConfig()).baseRatio;
    const plan = priceBandPlan(
        products.map((product) => product.price),
        settings,
        state.baseRatio,
    );
    if (!plan) return null;
    const under = products.filter((product) => product.price <= plan.threshold);
    const allowed = new Set(
        await filterInOrder(
            state,
            under.map((product) => product.id),
            under.length,
            { dedupe: true },
        ),
    );
    const tiles = rankPickProducts(
        under.filter((product) => allowed.has(product.id)),
        state.neighbor,
    );
    if (tiles.length < CARD_TILES) return null;
    return {
        kind: "price_band",
        categoryId,
        priceMax: plan.threshold,
        items: tiles.map((id) => ({
            id,
            reasons: (state.neighbor.get(id) ?? 0) > 0 ? ["related"] : ["in_category"],
            categoryId,
        })),
        subcategories: [],
    };
}

/** A category's (and its descendants') sellable products with popularity, trend and age (W10, W11). */
async function loadCategoryPool(
    categoryIds: number[],
    limit: number,
): Promise<Array<{ id: number; pop: number; trend: number; createdAt: number }>> {
    if (categoryIds.length === 0) return [];
    const rows = await currentTrx().rawQuery<{
        rows: Array<{ id: string | number; pop: number | null; trend: number | null; created_at: Date | string }>;
    }>(
        `SELECT products.id, st.pop, st.trend, products.created_at
           FROM products
      LEFT JOIN product_stats st ON st.tenant_id = products.tenant_id AND st.product_id = products.id
          WHERE products.tenant_id = ? AND ${SELLABLE_SQL}
            AND EXISTS (SELECT 1 FROM product_category_links l WHERE l.product_id = products.id AND l.category_id = ANY(?::bigint[]))
       ORDER BY COALESCE(st.trend, 0) DESC, st.popularity_rank ASC NULLS LAST, products.id
          LIMIT ${Math.max(1, Math.min(500, limit))}`,
        [String(currentTenantId()), categoryIds],
    );
    return rows.rows.map((row) => ({
        id: Number(row.id),
        pop: Number(row.pop ?? 0),
        trend: Number(row.trend ?? 0),
        createdAt: new Date(row.created_at).getTime(),
    }));
}

/** A category and every category under it. */
function subtree(categoryId: number, parents: ReadonlyMap<number, number | null>): number[] {
    return [...parents.keys()].filter((id) => withAncestors(id, parents).includes(categoryId));
}

/** The shop's tier (0 before the first nightly run). */
async function shopTier(): Promise<number> {
    const result = await currentTrx().rawQuery<{ rows: Array<{ tier: number }> }>(
        "SELECT tier FROM rec_shop_state WHERE tenant_id = ?",
        [String(currentTenantId())],
    );
    return Number(result.rows[0]?.tier ?? 0);
}

/** The visitor's top eligible card-level categories, minus the merchant's excluded ones. */
function topCategories(state: PageState, limit: number): number[] {
    const { facts, affinity, exclusions } = state;
    return rankCardCategories(affinity, facts, new Set(), limit + exclusions.categoryIds.size)
        .filter((id) => !inExcludedCategory([id], exclusions.categoryIds, facts.parents))
        .slice(0, limit);
}

/**
 * W10 Popular in your categories: the top two categories' trending lists (T0: their decayed
 * popularity), taken in turns. Personal only once the shop's harness gate is open (D18).
 */
async function popularInCategories(state: PageState, widget: PersonalWidgetRequest): Promise<Computed> {
    if (!gateOpen(state.gates, "popular_in_categories")) return { personal: false, items: [] };
    const count = widgetCount(widget);
    const top = topCategories(state, 2);
    if (top.length === 0) return { personal: false, items: [] };
    const useTrend = (await shopTier()) >= 1;
    const lists: number[][] = [];
    const trendingIds = new Set<number>();
    for (const categoryId of top) {
        const pool = await loadCategoryPool(subtree(categoryId, state.facts.parents), count * 3);
        for (const entry of pool) if (useTrend && entry.trend > 0) trendingIds.add(entry.id);
        lists.push(popularOrder(pool, useTrend));
    }
    const merged = mergeAlternately(lists);
    const ids = await filterInOrder(state, merged, count, { dedupe: true });
    if (ids.length < POPULAR_IN_MIN) return { personal: false, items: [] };
    for (const id of ids) state.shown.add(id);
    return {
        personal: true,
        items: ids.map((id) => ({ id, reasons: [trendingIds.has(id) ? "trending" : "in_category"], categoryId: null })),
        categoryIds: top,
    };
}

/** Several products' stored lists of one kind (one statement), in list order. */
async function loadNeighborLists(ids: number[], kind: keyof typeof NEIGHBOR_KIND): Promise<Map<number, number[]>> {
    const result = new Map<number, number[]>();
    if (ids.length === 0) return result;
    const rows = await currentTrx().rawQuery<{
        rows: Array<{ product_id: string | number; neighbor_ids: Array<string | number> }>;
    }>(
        "SELECT product_id, neighbor_ids FROM product_neighbors WHERE tenant_id = ? AND kind = ? AND product_id = ANY(?::bigint[])",
        [String(currentTenantId()), NEIGHBOR_KIND[kind], ids],
    );
    for (const row of rows.rows) result.set(Number(row.product_id), row.neighbor_ids.map(Number));
    return result;
}

/** Several products' current cross-sells ("goes with" picks), in their drag-and-drop order. */
async function loadCrossSells(ids: number[]): Promise<Map<number, number[]>> {
    const result = new Map<number, number[]>();
    if (ids.length === 0) return result;
    const rows = await currentTrx().rawQuery<{
        rows: Array<{ product_id: string | number; related_product_id: string | number }>;
    }>(
        `SELECT product_id, related_product_id FROM product_cross_sells
          WHERE tenant_id = ? AND product_id = ANY(?::bigint[]) ORDER BY product_id, position, related_product_id`,
        [String(currentTenantId()), ids],
    );
    for (const row of rows.rows) {
        const list = result.get(Number(row.product_id)) ?? [];
        list.push(Number(row.related_product_id));
        result.set(Number(row.product_id), list);
    }
    return result;
}

/** Each anchor's complement list: the merchant's cross-sells first, then the stored goes-with list (W3). */
async function complementLists(state: PageState, anchors: number[]): Promise<Map<number, number[]>> {
    const [picks, stored] = await Promise.all([loadCrossSells(anchors), loadNeighborLists(anchors, "goes_with")]);
    const lists = new Map<number, number[]>();
    for (const anchor of anchors) {
        const automatic = !state.exclusions.automaticOff.has(anchor);
        lists.set(anchor, [...new Set([...(picks.get(anchor) ?? []), ...(automatic ? (stored.get(anchor) ?? []) : [])])]);
    }
    return lists;
}

/**
 * W11 Picked for you: W9's candidates, popular products and new arrivals in the visitor's top
 * categories and, for members, complements of recent purchases; rank-normalized and summed, then
 * calibrated to the profile's category mix; at most 24. Needs 3 distinct products with real evidence
 * and 8 items after the filters. Personal only once the shop's harness gate is open (D18).
 */
async function pickedForYou(state: PageState, widget: PersonalWidgetRequest): Promise<Computed> {
    if (!gateOpen(state.gates, "picked_for_you")) return { personal: false, items: [] };
    const count = Math.min(PICKED_MAX, widgetCount(widget));
    if (new Set(state.seeds.map((seed) => seed.productId)).size < PICKED_MIN_EVIDENCE) return { personal: false, items: [] };
    const top = topCategories(state, 3);
    const related = scoreRelatedViewed(state.recentOrder.slice(0, RELATED_SEEDS), state.lists).map((candidate) => candidate.id);
    const pools = await Promise.all(top.map((categoryId) => loadCategoryPool(subtree(categoryId, state.facts.parents), 60)));
    const popular = mergeAlternately(pools.map((pool) => popularOrder(pool, false)));
    const newest = mergeAlternately(
        pools.map((pool) => [...pool].sort((a, b) => b.createdAt - a.createdAt || b.id - a.id).map((entry) => entry.id)),
    );
    const purchases = state.request.customerId !== null ? [...state.purchasedRecent].slice(0, 10) : [];
    const complements = complementScores(purchases, await complementLists(state, purchases)).map((entry) => entry.id);
    const scored = sumRankNormalized([related, popular, newest, complements]);
    const facts = await loadCandidateFacts(scored.map((entry) => entry.id));
    const allowed = new Set(
        rerank(
            scored.map((entry) => ({ id: entry.id, score: entry.score })),
            {
                facts,
                parents: state.facts.parents,
                count: scored.length,
                anchors: new Set(state.recentOrder),
                cart: state.cart,
                purchased: state.purchased,
                notInterested: state.notInterested,
                shown: state.shown,
                exclusions: state.exclusions,
                diversity: false,
            },
        ).ids,
    );
    const mix = new Map(top.map((id) => [id, state.affinity.get(id)?.a ?? 0]));
    const inProfile = (id: number) => {
        for (const leaf of facts.get(id)?.categories ?? []) {
            const hit = withAncestors(leaf, state.facts.parents).find((category) => mix.has(category));
            if (hit !== undefined) return hit;
        }
        return null;
    };
    const ids = mixMatchedPick(
        scored.filter((entry) => allowed.has(entry.id)),
        inProfile,
        mix,
        count,
    );
    if (ids.length < PICKED_MIN) return { personal: false, items: [] };
    const reasonOf = (id: number): RecReason => {
        if (related.includes(id)) return "related";
        if (complements.includes(id)) return "complement";
        if (popular.slice(0, count).includes(id)) return "in_category";
        return "new";
    };
    for (const id of ids) state.shown.add(id);
    return { personal: true, items: ids.map((id) => ({ id, reasons: [reasonOf(id)], categoryId: inProfile(id) })) };
}

/** Products of the listing's own category with their brands, and every seed product's brands (W19). */
async function loadBrandFacts(
    categoryId: number,
    seedIds: number[],
): Promise<{ listing: Map<number, number>; listingSize: number; seedBrands: Map<number, number[]> }> {
    const tenant = String(currentTenantId());
    const listing = await currentTrx().rawQuery<{ rows: Array<{ brand_id: string | number; n: string | number }> }>(
        `SELECT b.brand_id, count(DISTINCT products.id) AS n
           FROM product_category_links l
           JOIN products ON products.id = l.product_id
           JOIN product_brand_links b ON b.product_id = products.id
          WHERE l.tenant_id = ? AND l.category_id = ? AND ${SELLABLE_SQL}
       GROUP BY b.brand_id`,
        [tenant, categoryId],
    );
    const size = await currentTrx().rawQuery<{ rows: Array<{ n: string | number }> }>(
        `SELECT count(*) AS n FROM product_category_links l JOIN products ON products.id = l.product_id
          WHERE l.tenant_id = ? AND l.category_id = ? AND ${SELLABLE_SQL}`,
        [tenant, categoryId],
    );
    const seedBrands = new Map<number, number[]>();
    if (seedIds.length > 0) {
        const rows = await currentTrx().rawQuery<{ rows: Array<{ product_id: string | number; brand_id: string | number }> }>(
            "SELECT product_id, brand_id FROM product_brand_links WHERE tenant_id = ? AND product_id = ANY(?::bigint[])",
            [tenant, seedIds],
        );
        for (const row of rows.rows) {
            const list = seedBrands.get(Number(row.product_id)) ?? [];
            list.push(Number(row.brand_id));
            seedBrands.set(Number(row.product_id), list);
        }
    }
    return {
        listing: new Map(listing.rows.map((row) => [Number(row.brand_id), num(row.n)])),
        listingSize: num(size.rows[0]?.n),
        seedBrands,
    };
}

/**
 * W19 Your shortcuts in this category: up to 2 child categories and 2 brands of the listing's
 * category where the visitor viewed at least 2 distinct products (D ≥ 2), by a(·) / b(·), each only when
 * its filtered listing holds 4+ sellable products. Price is never a personal chip.
 */
async function categoryShortcuts(state: PageState, widget: PersonalWidgetRequest): Promise<Computed> {
    const categoryId = widget.categoryId;
    const { facts, exclusions } = state;
    if (categoryId === undefined || !facts.parents.has(categoryId)) return { personal: false, items: [] };
    if (inExcludedCategory([categoryId], exclusions.categoryIds, facts.parents)) return { personal: false, items: [] };
    const children = (childrenOf(facts.parents).get(categoryId) ?? [])
        .filter((id) => !inExcludedCategory([id], exclusions.categoryIds, facts.parents))
        .map((id) => ({ id, items: facts.ownSellable.get(id) ?? 0 }));
    const inside = state.seeds.filter((seed) =>
        (state.productCategories.get(seed.productId) ?? []).some((leaf) =>
            withAncestors(leaf, facts.parents).includes(categoryId),
        ),
    );
    const brandFacts = await loadBrandFacts(categoryId, [...new Set(inside.map((seed) => seed.productId))]);
    const brands = [...brandFacts.listing].filter(([id]) => !exclusions.brandIds.has(id)).map(([id, items]) => ({ id, items }));
    const share = new Map(
        [...brandFacts.listing].map(([id, items]) => [id, brandFacts.listingSize > 0 ? items / brandFacts.listingSize : 0]),
    );
    const brandScores = brandAffinity(inside, brandFacts.seedBrands, share, state.request.now);
    const picked = rankShortcuts(children, state.affinity, brands, brandScores);
    const chips = [
        ...picked.categories.map((id) => ({ kind: "category" as const, id, count: facts.ownSellable.get(id) ?? 0 })),
        ...picked.brands.map((id) => ({ kind: "brand" as const, id, count: brandFacts.listing.get(id) ?? 0 })),
    ]
        .filter((chip) => chip.count >= SHORTCUT_MIN_ITEMS)
        .slice(0, widgetCount(widget));
    return { personal: chips.length > 0, items: [], chips };
}

/**
 * W13 For your next order: complements of what was just bought (merchant cross-sells, then the
 * stored goes-with lists), never what was bought. Below 4 it falls back to W9 from the shopper's views
 * (the success page cannot read a guest's order), else the page keeps its best sellers.
 */
async function nextOrder(state: PageState, widget: PersonalWidgetRequest): Promise<Computed> {
    const count = widgetCount(widget);
    const anchors = [...new Set(widget.anchorIds ?? [])].filter((id) => state.productCategories.has(id)).slice(0, 10);
    if (anchors.length > 0) {
        const scored = complementScores(anchors, await complementLists(state, anchors));
        const facts = await loadCandidateFacts(scored.map((entry) => entry.id));
        const result = rerank(scored, {
            facts,
            parents: state.facts.parents,
            count,
            minCount: NEXT_ORDER_MIN,
            anchors: new Set(anchors),
            cart: state.cart,
            purchased: new Set([...state.purchased, ...anchors]),
            notInterested: state.notInterested,
            shown: state.shown,
            exclusions: state.exclusions,
        });
        if (result.enough) {
            for (const id of result.ids) state.shown.add(id);
            return {
                personal: true,
                items: result.ids.map((id) => ({ id, reasons: ["complement"], categoryId: null })),
                basis: "purchase",
            };
        }
    }
    const fallback = await relatedViewed(state, { key: "related_viewed", count: Math.max(RELATED_MIN, count) });
    if (!fallback.personal) return { personal: false, items: [] };
    return { personal: true, items: fallback.items.slice(0, Math.max(RELATED_MIN, count)), basis: "views" };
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
    /** "Not interested" items are never used for recommendations. */
    for (const id of notInterested) viewedAt.delete(id);
    seeds = seeds.filter((seed) => !notInterested.has(seed.productId));
    const recentOrder = [...viewedAt].sort((a, b) => b[1].getTime() - a[1].getTime()).map(([id]) => id);
    const cart = new Set(request.cart);
    for (const id of cart) if (!notInterested.has(id)) seeds.push({ productId: id, kind: "cart", at: null });
    seeds = seeds.slice(0, MAX_SEEDS + cart.size);

    const hasAnchors = request.widgets.some((widget) => (widget.anchorIds ?? []).length > 0);
    if (seeds.length === 0 && !hasAnchors) return { ...base, eligible: false, widgets: fallbackWidgets(request.widgets) };

    const nbrSeeds = recentOrder.slice(0, NEIGHBOR_SEEDS);
    const wantsGate = request.widgets.some((widget) => widget.key === "popular_in_categories" || widget.key === "picked_for_you");
    const [facts, exclusions, lists, gates] = await Promise.all([
        loadCategoryFacts(),
        loadMerchantExclusions(),
        loadSimilarLists(nbrSeeds),
        wantsGate
            ? readPhase2Gates()
            : Promise.resolve({ evaluated_at: null, popular_in_categories: null, picked_for_you: null }),
    ]);
    const anchorIds = request.widgets.flatMap((widget) => widget.anchorIds ?? []);
    const seedIds = [...new Set([...seeds.map((seed) => seed.productId), ...purchasedRecent, ...anchorIds])];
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
        seeds: known,
        visitorEvidence: visitorHasEvidence(known, now),
        gates,
    };

    /** Scored in page-dedupe order: the deals band, the offer cards, then W9. */
    const computed = new Map<RecRequestWidget, Computed>();
    let bandPersonal = false;
    const band = request.widgets.find((widget) => widget.key === "deals_for_you");
    if (band && !state.visitorEvidence) computed.set("deals_for_you", { personal: false, items: [] });
    else if (band) {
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
    /** Phase 2, in the same page-dedupe order after W9. */
    const phase2: Array<[RecRequestWidget, (state: PageState, widget: PersonalWidgetRequest) => Promise<Computed>]> = [
        ["popular_in_categories", popularInCategories],
        ["picked_for_you", pickedForYou],
        ["category_shortcuts", categoryShortcuts],
        ["next_order", nextOrder],
    ];
    for (const [key, compute] of phase2) {
        const widget = request.widgets.find((entry) => entry.key === key);
        if (widget) computed.set(key, await compute(state, widget));
    }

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
        for (const id of entry.categoryIds ?? []) categoryIds.add(id);
        for (const chip of entry.chips ?? []) if (chip.kind === "category") categoryIds.add(chip.id);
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
    const brandIds = [...computed.values()].flatMap((entry) =>
        entry.personal ? (entry.chips ?? []).filter((chip) => chip.kind === "brand").map((chip) => chip.id) : [],
    );
    const [hydrated, labels, headlines, brandLabels] = await Promise.all([
        productCards([...productIds], request.locale),
        loadCategoryLabels([...categoryIds], request.locale),
        loadCardHeadlines(
            pickCategories.map((card) => card.categoryId!),
            request.locale,
        ),
        loadBrandLabels(brandIds, request.locale),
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
                return tiles >= CARD_TILES
                    ? [{ kind: card.kind, price_max: card.priceMax ?? null, category, headline, items, categories }]
                    : [];
            });
            if (out.cards.length === 0) return { key: widget.key, personal: false, source: "fallback", items: [] };
        }
        if (entry.seedId !== undefined) {
            const seed = entry.seedId === null ? null : hydrated.get(entry.seedId);
            out.seed = seed ? { id: entry.seedId!, name: (seed.name as string | null | undefined) ?? null } : null;
        }
        if (entry.categoryIds) {
            out.categories = entry.categoryIds.flatMap((id) => {
                const label = labels.get(id);
                return label ? [label] : [];
            });
            if (out.categories.length === 0) return { key: widget.key, personal: false, source: "fallback", items: [] };
        }
        if (entry.chips) {
            out.chips = entry.chips.flatMap((chip): ShortcutChip[] => {
                const label = chip.kind === "category" ? labels.get(chip.id) : brandLabels.get(chip.id);
                return label ? [{ kind: chip.kind, id: chip.id, name: label.name, slug: label.slug, count: chip.count }] : [];
            });
            if (out.chips.length === 0) return { key: widget.key, personal: false, source: "fallback", items: [] };
        }
        if (entry.basis) out.basis = entry.basis;
        return out;
    });
    return { ...base, eligible, widgets };
}
