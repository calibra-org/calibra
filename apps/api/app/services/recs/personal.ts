import cache from "@adonisjs/cache/services/main";
import { randomUUID } from "node:crypto";

import { CacheKeys, CacheTags } from "#services/cache_keys";
import {
    DEAL_ENDS_AT_SQL,
    DEAL_POSITION_SQL,
    HAS_LIVE_DEAL_SQL,
    LIVE_DEAL_SQL,
    SALE_ACTIVE_SQL,
} from "#services/merchandising/catalog_sql";
import { readMerchandisingSettings } from "#services/merchandising/merchandising_settings";
import type { RecReason, RecWidgetKey } from "#services/recs/codes";
import { type PoolItem, rankDealsForYou } from "#services/recs/deals_for_you";
import { SALE_STATUSES } from "#services/recs/popularity";
import { type CategoryFacts, categoryAffinity, MAX_SEEDS, productAffinity, type Seed } from "#services/recs/profile";
import { loadHonestDiscounts } from "#services/recs/reference_price";
import { assignVisitorArm, isPersonalizationActive, type RecVariant } from "#services/recs/rollout";
import { productCards } from "#services/shopper_context";
import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * The batched personal endpoint's engine (`POST /storefront/recs/personal`, `docs/recommendations.md`
 * §6.6–6.7, D8, D9). One request per page carries the browser's viewed list (guests) or reads the
 * member's history, scores every personal widget the page holds and answers the cards.
 *
 * - **Live?** The shop's switch (default on, D-Q3) and the platform rollout decide; when off nothing
 *   is scored and every widget keeps its public fallback.
 * - **Arm.** 10% of visitors are held out (`assignVisitorArm`). Scoring still runs for them, so
 *   `eligible` means the same in both arms (§7.2); a holdout visitor gets the fallback.
 * - **Never stored.** Seeds come from the body (guests) or the member's own tables; nothing about the
 *   visitor is written here. Impressions and clicks arrive later through the signed beacon.
 */

/** How many items a widget may ask for (the band's `count` bounds). */
export const WIDGET_COUNT = { min: 4, max: 16 } as const;
/** The band's pool is capped (§4.8: at most 500, best quality first). */
export const POOL_LIMIT = 500;
/** Purchases exclude an item for this long (§4.8). */
export const PURCHASE_EXCLUSION_DAYS = 60;

const DAY_MS = 86_400_000;

export interface PersonalRequest {
    visitorId: string | null;
    noTracking: boolean;
    customerId: number | null;
    widgets: Array<{ key: RecWidgetKey; count: number }>;
    /** The browser's list (guests): product id and the time of the last view, newest first. */
    viewed: Array<{ id: number; at: Date }>;
    /** Product ids in the shopper's cart (the client's own copy). */
    cart: number[];
    /** The device's own purchases (guests), used only to exclude. */
    purchased: number[];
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

export interface PersonalWidget {
    key: RecWidgetKey;
    personal: boolean;
    source: "personal" | "fallback";
    items: PersonalItem[];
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

/** The deals band's pool (curated deals, else the automatic on-sale fallback) with the scoring features. */
async function buildDealPool(fallbackEnabled: boolean): Promise<CachedPool> {
    const trx = currentTrx();
    const tenant = String(currentTenantId());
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
                    curated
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
export async function loadDealPool(): Promise<{ curated: boolean; items: PoolItem[] }> {
    const { dealsFallback } = await readMerchandisingSettings();
    const tenantId = currentTenantId();
    const cached = await cache.getOrSet({
        key: CacheKeys.recs.dealPool(tenantId, { fallback: dealsFallback }),
        ttl: "60s",
        tags: [CacheTags.merchandisingDeals(tenantId), CacheTags.catalogProducts(tenantId)],
        factory: () => buildDealPool(dealsFallback),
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

/** Answer one page's personal widgets (tenant context required). */
export async function personalRecs(request: PersonalRequest): Promise<PersonalResponse> {
    if (!(await isPersonalizationActive())) return inactiveResponse(request.widgets);
    const requestId = randomUUID();
    const arm = assignVisitorArm({ visitorId: request.visitorId, noTracking: request.noTracking });
    const base = { request_id: requestId, active: true, variant: arm.variant, analyzed: arm.analyzed };

    const { now } = request;
    let seeds: Seed[];
    let viewedAt: Map<number, Date>;
    let purchased: Set<number>;
    let recentOrder: number[];
    if (request.customerId !== null) {
        const history = await loadMemberHistory(request.customerId, now);
        seeds = history.seeds;
        viewedAt = history.viewedAt;
        purchased = history.purchased;
        recentOrder = [...history.viewedAt.keys()];
    } else {
        viewedAt = new Map();
        for (const entry of request.viewed) if (!viewedAt.has(entry.id)) viewedAt.set(entry.id, entry.at);
        seeds = [...viewedAt].map(([productId, at]) => ({ productId, kind: "view" as const, at }));
        purchased = new Set(request.purchased);
        recentOrder = [...viewedAt.keys()];
    }
    const cart = new Set(request.cart);
    for (const id of cart) seeds.push({ productId: id, kind: "cart", at: null });
    seeds = seeds.slice(0, MAX_SEEDS + cart.size);

    if (seeds.length === 0) return { ...base, eligible: false, widgets: fallbackWidgets(request.widgets) };

    const [pool, facts] = await Promise.all([loadDealPool(), loadCategoryFacts()]);
    const seedIds = [...new Set(seeds.map((seed) => seed.productId))];
    const productCategories = await loadProductCategories(seedIds);
    for (const item of pool.items) productCategories.set(item.id, item.categories);
    /** Seeds must be this shop's products: anything the shop does not know is dropped. */
    const known = seeds.filter((seed) => productCategories.has(seed.productId));
    const affinity = categoryAffinity(known, productCategories, facts, now);
    const poolIds = new Set(pool.items.map((item) => item.id));
    const viewedInPool = new Map([...viewedAt].filter(([id]) => poolIds.has(id)));
    const priceAtView = await loadPriceAtView(viewedInPool);
    const shownByRecent = new Set(recentOrder.slice(0, Math.max(0, request.shownRecent)));
    const excluded = new Set([...cart, ...purchased]);

    const widgets: PersonalWidget[] = [];
    let eligible = false;
    const cards = new Map<string, number[]>();
    const ranked = new Map<string, ReturnType<typeof rankDealsForYou>>();
    for (const widget of request.widgets) {
        if (widget.key !== "deals_for_you") continue;
        const result = rankDealsForYou({
            pool: pool.items,
            curated: pool.curated,
            viewedAt: viewedInPool,
            priceAtView,
            affinity: new Map(pool.items.map((item) => [item.id, productAffinity(item.categories, affinity, facts.parents)])),
            parents: facts.parents,
            excluded,
            shownByRecent,
            count: widget.count,
            now,
        });
        if (result.personal) eligible = true;
        ranked.set(widget.key, result);
        cards.set(
            widget.key,
            result.items.map((item) => item.id),
        );
    }

    const showPersonal = eligible && arm.variant === "treatment";
    const hydrated = showPersonal ? await productCards([...cards.values()].flat(), request.locale) : new Map();
    for (const widget of request.widgets) {
        const result = ranked.get(widget.key);
        if (!showPersonal || !result?.personal) {
            widgets.push({ key: widget.key, personal: false, source: "fallback", items: [] });
            continue;
        }
        const items: PersonalItem[] = [];
        for (const item of result.items) {
            const product = hydrated.get(item.id);
            if (product) items.push({ product, reasons: item.reasons, category_id: item.categoryId });
        }
        widgets.push({ key: widget.key, personal: true, source: "personal", items });
    }
    return { ...base, eligible, widgets };
}
