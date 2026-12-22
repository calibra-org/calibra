import { REC_EVENT_KIND } from "#services/recs/codes";
import type { ContentProduct } from "#services/recs/content";
import {
    type Basket,
    type BasketItem,
    decayWeight,
    MAX_BASKET_ITEMS,
    REC_CLICK_VIEW_WEIGHT,
    RELATIONS,
} from "#services/recs/cooccurrence";
import { MAX_SESSION_PRODUCT_VIEWS, SALE_STATUSES } from "#services/recs/popularity";
import { SELLABLE_STOCK, SHOWABLE_VISIBILITY } from "#services/recs/rerank";
import { notSampleOrderSql } from "#services/samples/sample_kinds";
import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * The raw signals behind the neighbour lists and the offline harness (`docs/recommendations-reference.md`),
 * read under the shop's RLS context with the explicit tenant predicate on every
 * table. Every loader takes a time window, so the harness can train on data up to a split
 * date and test on what came after it.
 *
 * Noise filters at the source: synthetic sessions, sessions with more than 60 product views,
 * sessions with more than 30 views averaging under 2 seconds apart, and every session of a visitor
 * with more than 50 sessions in one Tehran day are dropped. Staff devices never reach the tables
 * (their beacons are dropped at collection) and staff orders are excluded here.
 */

const DAY_MS = 86_400_000;
/** A visitor with more sessions than this in one day is a bot or a script. */
export const MAX_SESSIONS_PER_VISITOR_DAY = 50;
/** A rec click counts for a view of the same product in the same session within this window. */
export const REC_CLICK_WINDOW_MINUTES = 10;
/** One buyer's orders within this many days merge into one co-buy basket. */
export const BUYER_MERGE_DAYS = 30;

export interface ViewEvent {
    productId: number;
    at: Date;
    /** Reached through a recommendation click (never a harness target, weighs 0.25 in baskets). */
    viaRec: boolean;
}

/** One clean visit's product views, in time order (repeats kept: the harness needs the sequence). */
export interface ViewSession {
    sessionId: number;
    visitor: string;
    startedAt: Date;
    views: ViewEvent[];
}

export interface Window {
    /** Inclusive start. */
    from: Date;
    /** Inclusive end. */
    to: Date;
}

const tenantParam = (): string => String(currentTenantId());

/** Clean visits with product views, started inside the window. */
export async function loadViewSessions(window: Window): Promise<ViewSession[]> {
    const tenant = tenantParam();
    const result = await currentTrx().rawQuery<{
        rows: Array<{
            session_id: string | number;
            visitor_hash: string;
            started_at: Date;
            product_id: string | number;
            occurred_at: Date;
            via_rec: boolean;
        }>;
    }>(
        `WITH params AS (SELECT ?::bigint AS tenant_id, ?::timestamptz AS t_from, ?::timestamptz AS t_to),
         sessions AS (
            SELECT s.id, s.visitor_hash, s.started_at
              FROM analytics_sessions s CROSS JOIN params
             WHERE s.tenant_id = params.tenant_id AND NOT s.synthetic
               AND s.started_at >= params.t_from AND s.started_at <= params.t_to
         ),
         busy AS (
            SELECT s.visitor_hash
              FROM analytics_sessions s CROSS JOIN params
             WHERE s.tenant_id = params.tenant_id
               AND s.started_at >= params.t_from AND s.started_at <= params.t_to
             GROUP BY s.visitor_hash, (s.started_at AT TIME ZONE 'Asia/Tehran')::date
            HAVING count(*) > ${MAX_SESSIONS_PER_VISITOR_DAY}
         ),
         events AS (
            SELECT e.session_id, e.product_id, e.occurred_at
              FROM analytics_events e
              JOIN sessions s ON s.id = e.session_id
              CROSS JOIN params
             WHERE e.tenant_id = params.tenant_id AND e.product_id IS NOT NULL AND e.occurred_at <= params.t_to
         ),
         shape AS (
            SELECT session_id, count(*) AS n,
                   extract(epoch FROM (max(occurred_at) - min(occurred_at))) AS span
              FROM events GROUP BY session_id
         )
         SELECT e.session_id, s.visitor_hash, s.started_at, e.product_id, e.occurred_at,
                EXISTS (
                    SELECT 1 FROM rec_events r CROSS JOIN params
                     WHERE r.tenant_id = params.tenant_id AND r.session_id = e.session_id
                       AND r.product_id = e.product_id AND r.kind = ${REC_EVENT_KIND.click}
                       AND r.occurred_at BETWEEN e.occurred_at - interval '${REC_CLICK_WINDOW_MINUTES} minutes'
                                             AND e.occurred_at + interval '1 minute'
                ) AS via_rec
           FROM events e
           JOIN sessions s ON s.id = e.session_id
           JOIN shape sh ON sh.session_id = e.session_id
          WHERE sh.n <= ${MAX_SESSION_PRODUCT_VIEWS}
            AND NOT (sh.n > 30 AND sh.span / (sh.n - 1) < 2)
            AND s.visitor_hash NOT IN (SELECT visitor_hash FROM busy)
          ORDER BY e.session_id, e.occurred_at, e.product_id`,
        [tenant, window.from, window.to],
    );
    const sessions: ViewSession[] = [];
    let current: ViewSession | null = null;
    for (const row of result.rows) {
        const sessionId = Number(row.session_id);
        if (!current || current.sessionId !== sessionId) {
            current = { sessionId, visitor: row.visitor_hash, startedAt: new Date(row.started_at), views: [] };
            sessions.push(current);
        }
        current.views.push({ productId: Number(row.product_id), at: new Date(row.occurred_at), viaRec: row.via_rec === true });
    }
    return sessions;
}

/** A session's co-view basket: its first 20 distinct products in time order, rec-click views at 0.25. */
export function sessionBasket(session: ViewSession, now: Date): Basket {
    const items: BasketItem[] = [];
    const index = new Map<number, BasketItem>();
    for (const view of session.views) {
        const weight = view.viaRec ? REC_CLICK_VIEW_WEIGHT : 1;
        const known = index.get(view.productId);
        if (known) {
            known.weight = Math.max(known.weight, weight);
            continue;
        }
        if (items.length >= MAX_BASKET_ITEMS) continue;
        const item = { productId: view.productId, weight };
        index.set(view.productId, item);
        items.push(item);
    }
    return {
        owner: `v:${session.visitor}`,
        weight: decayWeight(now.getTime() - session.startedAt.getTime(), RELATIONS.co_view.halfLifeDays),
        items,
    };
}

/** Carts (current and abandoned) with their lines added inside the window, as co-cart baskets. */
export async function loadCartBaskets(window: Window, now: Date): Promise<Basket[]> {
    const tenant = tenantParam();
    const result = await currentTrx().rawQuery<{
        rows: Array<{ cart_id: string | number; owner: string; product_id: string | number; added_at: Date }>;
    }>(
        `SELECT c.id AS cart_id,
                COALESCE('c:' || c.customer_id::text, 'k:' || c.id::text) AS owner,
                ci.product_id, ci.created_at AS added_at
           FROM carts c
           JOIN cart_items ci ON ci.cart_id = c.id AND ci.tenant_id = c.tenant_id
          WHERE c.tenant_id = ?
            AND ci.created_at >= ?::timestamptz AND ci.created_at <= ?::timestamptz
          ORDER BY c.id, ci.created_at, ci.id`,
        [tenant, window.from, window.to],
    );
    const byCart = new Map<number, { owner: string; latest: number; items: BasketItem[] }>();
    for (const row of result.rows) {
        const id = Number(row.cart_id);
        let cart = byCart.get(id);
        if (!cart) {
            cart = { owner: row.owner, latest: 0, items: [] };
            byCart.set(id, cart);
        }
        cart.latest = Math.max(cart.latest, new Date(row.added_at).getTime());
        cart.items.push({ productId: Number(row.product_id), weight: 1 });
    }
    return [...byCart.values()].map((cart) => ({
        owner: cart.owner,
        weight: decayWeight(now.getTime() - cart.latest, RELATIONS.co_cart.halfLifeDays),
        items: cart.items,
    }));
}

/** One qualifying order: a sale status, not a staff order, not deleted. */
export interface OrderRecord {
    orderId: number;
    buyer: string;
    at: Date;
    productIds: number[];
}

/** Qualifying orders placed inside the window, with their product lines. */
export async function loadOrders(window: Window): Promise<OrderRecord[]> {
    const tenant = tenantParam();
    const result = await currentTrx().rawQuery<{
        rows: Array<{ order_id: string | number; buyer: string; created_at: Date; product_id: string | number }>;
    }>(
        // oxlint-disable-next-line raayti/orders-listed-scope -- sold statuses only (on hold, processing, completed); an unpaid document order is never in one
        `SELECT o.id AS order_id, o.created_at,
                COALESCE('c:' || o.customer_id::text,
                         'p:' || NULLIF(right(regexp_replace(COALESCE(a.phone, ''), '\\D', '', 'g'), 10), ''),
                         'o:' || o.id::text) AS buyer,
                li.product_id
           FROM orders o
           JOIN order_line_items li ON li.order_id = o.id AND li.tenant_id = o.tenant_id AND li.product_id IS NOT NULL
           LEFT JOIN order_addresses a ON a.order_id = o.id AND a.kind = 'billing' AND a.tenant_id = o.tenant_id
          WHERE o.tenant_id = ?
            AND o.status::text IN (${SALE_STATUSES.map(() => "?").join(", ")})
            AND NOT o.placed_by_staff AND o.deleted_at IS NULL AND ${notSampleOrderSql("o")}
            AND o.created_at >= ?::timestamptz AND o.created_at <= ?::timestamptz
          ORDER BY o.created_at, o.id`,
        [tenant, ...SALE_STATUSES, window.from, window.to],
    );
    const byOrder = new Map<number, OrderRecord>();
    for (const row of result.rows) {
        const id = Number(row.order_id);
        let order = byOrder.get(id);
        if (!order) {
            order = { orderId: id, buyer: row.buyer, at: new Date(row.created_at), productIds: [] };
            byOrder.set(id, order);
        }
        const productId = Number(row.product_id);
        if (!order.productIds.includes(productId)) order.productIds.push(productId);
    }
    return [...byOrder.values()];
}

/** Co-buy baskets: one buyer's orders within 30 days of the basket's first order merge into one. */
export function buyerBaskets(orders: ReadonlyArray<OrderRecord>, now: Date): Basket[] {
    const byBuyer = new Map<string, OrderRecord[]>();
    for (const order of orders) {
        const list = byBuyer.get(order.buyer) ?? [];
        list.push(order);
        byBuyer.set(order.buyer, list);
    }
    const baskets: Basket[] = [];
    for (const [buyer, list] of byBuyer) {
        list.sort((a, b) => a.at.getTime() - b.at.getTime() || a.orderId - b.orderId);
        let start = 0;
        let latest = 0;
        let items: BasketItem[] = [];
        const flush = () => {
            if (items.length > 0) {
                baskets.push({
                    owner: `b:${buyer}`,
                    weight: decayWeight(now.getTime() - latest, RELATIONS.co_buy.halfLifeDays),
                    items,
                });
            }
        };
        for (const order of list) {
            const at = order.at.getTime();
            if (items.length > 0 && at - start > BUYER_MERGE_DAYS * DAY_MS) {
                flush();
                items = [];
            }
            if (items.length === 0) start = at;
            latest = at;
            for (const productId of order.productIds) items.push({ productId, weight: 1 });
        }
        flush();
    }
    return baskets;
}

/** One product as the engine sees it: content features plus whether a widget may show it. */
export interface CatalogProduct extends ContentProduct {
    /** Published (has a product page): it gets lists of its own. */
    listed: boolean;
    /** Published, visible in the catalog, sellable and priced: it may appear in a list. */
    showable: boolean;
}

/** Every live product of the shop with its content features (names, categories, brands, terms, tags). */
export async function loadCatalog(): Promise<CatalogProduct[]> {
    const tenant = tenantParam();
    const result = await currentTrx().rawQuery<{
        rows: Array<{
            id: string | number;
            status: string;
            showable: boolean;
            price: string | number | null;
            names: string[] | null;
            categories: Array<string | number> | null;
            brands: Array<string | number> | null;
            terms: Array<string | number> | null;
            tags: Array<string | number> | null;
        }>;
    }>(
        `SELECT p.id, p.status,
                (p.status = 'publish'
                   AND p.catalog_visibility IN (${SHOWABLE_VISIBILITY.map((v) => `'${v}'`).join(", ")})
                   AND p.stock_status IN (${SELLABLE_STOCK.map((v) => `'${v}'`).join(", ")})
                   AND COALESCE(p.current_price, p.regular_price, 0) > 0) AS showable,
                COALESCE(p.current_price, p.regular_price) AS price,
                (SELECT array_agg(t.name ORDER BY t.locale) FROM product_translations t
                  WHERE t.product_id = p.id AND t.tenant_id = p.tenant_id) AS names,
                (SELECT array_agg(l.category_id ORDER BY l.category_id) FROM product_category_links l
                  WHERE l.product_id = p.id AND l.tenant_id = p.tenant_id) AS categories,
                (SELECT array_agg(b.brand_id ORDER BY b.brand_id) FROM product_brand_links b
                  WHERE b.product_id = p.id AND b.tenant_id = p.tenant_id) AS brands,
                (SELECT array_agg(DISTINCT lt.term_id) FROM product_attribute_links al
                   JOIN product_attribute_link_terms lt ON lt.link_id = al.id AND lt.tenant_id = al.tenant_id
                  WHERE al.product_id = p.id AND al.tenant_id = p.tenant_id) AS terms,
                (SELECT array_agg(g.tag_id ORDER BY g.tag_id) FROM product_tag_links g
                  WHERE g.product_id = p.id AND g.tenant_id = p.tenant_id) AS tags
           FROM products p
          WHERE p.tenant_id = ? AND p.deleted_at IS NULL
          ORDER BY p.id`,
        [tenant],
    );
    return result.rows.map((row) => ({
        id: Number(row.id),
        listed: row.status === "publish",
        showable: row.showable === true,
        price: row.price === null ? null : Number(row.price),
        names: row.names ?? [],
        categories: (row.categories ?? []).map(Number),
        brands: (row.brands ?? []).map(Number),
        terms: [...(row.terms ?? []).map((id) => `t:${id}`), ...(row.tags ?? []).map((id) => `g:${id}`)],
    }));
}

/** The merchant's picks: upsells ("similar picks") and cross-sells ("goes with"), in their order. */
export async function loadMerchantPicks(): Promise<{ similar: Map<number, number[]>; goesWith: Map<number, number[]> }> {
    const tenant = tenantParam();
    const read = async (table: "product_upsells" | "product_cross_sells") => {
        const result = await currentTrx().rawQuery<{
            rows: Array<{ product_id: string | number; related_product_id: string | number }>;
        }>(
            `SELECT product_id, related_product_id FROM ${table}
              WHERE tenant_id = ? ORDER BY product_id, position, related_product_id`,
            [tenant],
        );
        const picks = new Map<number, number[]>();
        for (const row of result.rows) {
            const id = Number(row.product_id);
            const list = picks.get(id) ?? [];
            list.push(Number(row.related_product_id));
            picks.set(id, list);
        }
        return picks;
    };
    return { similar: await read("product_upsells"), goesWith: await read("product_cross_sells") };
}

/** The window of a relation ending at `now` (90 / 180 / 365 days). */
export function relationWindow(relation: keyof typeof RELATIONS, now: Date): Window {
    return { from: new Date(now.getTime() - RELATIONS[relation].windowDays * DAY_MS), to: now };
}
