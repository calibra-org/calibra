import { MIN_ALSO_VIEWED, NEIGHBOR_KIND, NEIGHBOR_SOURCE, type NeighborKind, type NeighborSource } from "#services/recs/blend";
import { ContentModel } from "#services/recs/content";
import { LLR_THRESHOLD, RELATIONS } from "#services/recs/cooccurrence";
import { MAX_SESSION_PRODUCT_VIEWS, SALE_STATUSES } from "#services/recs/popularity";
import { type ProductRecList, productRecLists } from "#services/recs/product_lists";
import { loadProductPicks } from "#services/recs/related";
import { loadCandidateFacts, loadCategoryParents, loadMerchantExclusions, merchantExclusionReason } from "#services/recs/rerank";
import { loadCatalog } from "#services/recs/signals";
import { notSampleOrderSql } from "#services/samples/sample_kinds";
import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * The explain view (`docs/recommendations-reference.md`, P1.7): for one product, each of its three lists
 * as stored by the nightly build and as shoppers see it now, and for every item why it is there —
 * its source (merchant pick, co-view, co-cart, co-purchase, content, the same-category fallback),
 * its stored score, the distinct people behind the pair against the support gate, the content
 * similarity, and, when it is not shown, the reason. This is the merchant's trust and debugging
 * tool; there is no per-shopper explain view, by design.
 *
 * Evidence counts are recomputed for the anchor alone, live: distinct visitors who viewed both in
 * one clean visit (90 days; synthetic and > 60-product-view visits dropped), distinct carts holding
 * both (180 days), distinct buyers of both (365 days; staff, deleted and non-sale orders never).
 * They are people, never events, so one shopper can never make a pair. The nightly build adds a
 * significance test and time decay on top, so a pair can pass the people gate and still not be kept.
 */

export type ExplainStatus =
    | "shown"
    | "not_showable"
    | "missing"
    | "excluded_product"
    | "excluded_category"
    | "excluded_brand"
    | "automatic_off"
    | "not_shown";

export interface ExplainItem {
    product_id: number;
    name: string | null;
    source: NeighborSource | "fallback";
    /** The stored score (`null` for a current pick or a fallback item the nightly list does not hold yet). */
    score: number | null;
    /** 1-based position in the stored list, `null` when not stored. */
    stored_position: number | null;
    /** 1-based position shoppers see now, `null` when not shown. */
    shown_position: number | null;
    status: ExplainStatus;
    evidence: { co_view: number; co_cart: number; co_buy: number };
    /** Content similarity with the anchor (0–1), `null` when either product is not in the catalog any more. */
    similarity: number | null;
}

export interface ExplainList {
    kind: NeighborKind;
    /** When the nightly build last wrote this list, `null` when nothing is stored. */
    computed_at: string | null;
    /** What shoppers see in this list's slot now: the list itself, another list under its title, or nothing. */
    shown: { kind: NeighborKind; source: "list" | "fallback" } | null;
    items: ExplainItem[];
}

export interface ProductExplain {
    product: { id: number; name: string | null; published: boolean };
    /** Automatic suggestions shown beside the merchant's picks. */
    automatic: boolean;
    /** Why the merchant's exclusions keep this product itself out of other products' lists, else `null`. */
    excluded: "product" | "category" | "brand" | null;
    /** s_i: distinct visitors who viewed this product together with another one (the blend's weight). */
    support: number;
    gates: {
        co_view_people: number;
        co_cart_people: number;
        co_buy_buyers: number;
        significance: number;
        also_viewed_min: number;
    };
    shop: { tier: number | null; last_run_at: string | null };
    lists: ExplainList[];
}

const SOURCE_NAME = new Map<number, NeighborSource>(
    Object.entries(NEIGHBOR_SOURCE).map(([name, code]) => [code, name as NeighborSource]),
);
const KINDS: NeighborKind[] = ["similar", "also_viewed", "goes_with"];
const tenantParam = () => String(currentTenantId());
const iso = (value: Date | string | null | undefined) => (value ? new Date(value).toISOString() : null);

interface StoredRow {
    kind: number;
    neighbor_ids: Array<string | number>;
    scores: number[];
    sources: number[];
    support: number;
    computed_at: Date | string;
}

async function storedLists(productId: number): Promise<Map<number, StoredRow>> {
    const result = await currentTrx().rawQuery<{ rows: StoredRow[] }>(
        `SELECT kind, neighbor_ids, scores, sources, support, computed_at
           FROM product_neighbors WHERE tenant_id = ? AND product_id = ?`,
        [tenantParam(), productId],
    );
    return new Map(result.rows.map((row) => [Number(row.kind), row]));
}

async function productNames(ids: number[], locale: string): Promise<Map<number, string>> {
    const out = new Map<number, string>();
    if (ids.length === 0) return out;
    const result = await currentTrx().rawQuery<{ rows: Array<{ product_id: string | number; name: string }> }>(
        `SELECT DISTINCT ON (t.product_id) t.product_id, t.name
           FROM product_translations t
          WHERE t.tenant_id = ? AND t.product_id = ANY(?::bigint[])
       ORDER BY t.product_id, (t.locale = ?) DESC, (t.locale = 'fa') DESC, t.locale`,
        [tenantParam(), ids, locale],
    );
    for (const row of result.rows) out.set(Number(row.product_id), row.name);
    return out;
}

/** Distinct people behind each pair (anchor, neighbour), per relation (see the module comment). */
export async function pairEvidence(
    anchorId: number,
    neighborIds: number[],
    now: Date = new Date(),
): Promise<Map<number, { co_view: number; co_cart: number; co_buy: number }>> {
    const out = new Map<number, { co_view: number; co_cart: number; co_buy: number }>();
    for (const id of neighborIds) out.set(id, { co_view: 0, co_cart: 0, co_buy: 0 });
    if (neighborIds.length === 0) return out;
    const tenant = tenantParam();
    const since = (relation: keyof typeof RELATIONS) => new Date(now.getTime() - RELATIONS[relation].windowDays * 86_400_000);
    const trx = currentTrx();

    const views = await trx.rawQuery<{ rows: Array<{ product_id: string | number; people: string | number }> }>(
        `WITH sessions AS (
            SELECT s.id, s.visitor_hash
              FROM analytics_sessions s
             WHERE s.tenant_id = ? AND NOT s.synthetic AND s.started_at >= ?::timestamptz
               AND EXISTS (SELECT 1 FROM analytics_events a
                            WHERE a.tenant_id = s.tenant_id AND a.session_id = s.id AND a.product_id = ?)
         ),
         clean AS (
            SELECT e.session_id FROM analytics_events e JOIN sessions s ON s.id = e.session_id
             WHERE e.tenant_id = ? AND e.product_id IS NOT NULL
             GROUP BY e.session_id HAVING count(*) <= ${MAX_SESSION_PRODUCT_VIEWS}
         )
         SELECT e.product_id, count(DISTINCT s.visitor_hash) AS people
           FROM analytics_events e
           JOIN sessions s ON s.id = e.session_id
           JOIN clean c ON c.session_id = e.session_id
          WHERE e.tenant_id = ? AND e.product_id = ANY(?::bigint[])
          GROUP BY e.product_id`,
        [tenant, since("co_view"), anchorId, tenant, tenant, neighborIds],
    );
    for (const row of views.rows) out.get(Number(row.product_id))!.co_view = Number(row.people);

    const carts = await trx.rawQuery<{ rows: Array<{ product_id: string | number; people: string | number }> }>(
        `SELECT other.product_id, count(DISTINCT COALESCE('c:' || c.customer_id::text, 'k:' || c.id::text)) AS people
           FROM carts c
           JOIN cart_items mine ON mine.cart_id = c.id AND mine.tenant_id = c.tenant_id AND mine.product_id = ?
           JOIN cart_items other ON other.cart_id = c.id AND other.tenant_id = c.tenant_id AND other.product_id = ANY(?::bigint[])
          WHERE c.tenant_id = ? AND other.created_at >= ?::timestamptz
          GROUP BY other.product_id`,
        [anchorId, neighborIds, tenant, since("co_cart")],
    );
    for (const row of carts.rows) out.get(Number(row.product_id))!.co_cart = Number(row.people);

    const buys = await trx.rawQuery<{ rows: Array<{ product_id: string | number; people: string | number }> }>(
        // oxlint-disable-next-line raayti/orders-listed-scope -- sold statuses only (on hold, processing, completed); an unpaid document order is never in one
        `WITH qualifying AS (
            SELECT o.id,
                   COALESCE('c:' || o.customer_id::text,
                            'p:' || NULLIF(right(regexp_replace(COALESCE(a.phone, ''), '\\D', '', 'g'), 10), ''),
                            'o:' || o.id::text) AS buyer
              FROM orders o
              LEFT JOIN order_addresses a ON a.order_id = o.id AND a.kind = 'billing' AND a.tenant_id = o.tenant_id
             WHERE o.tenant_id = ? AND o.status::text IN (${SALE_STATUSES.map(() => "?").join(", ")})
               AND NOT o.placed_by_staff AND o.deleted_at IS NULL AND ${notSampleOrderSql("o")} AND o.created_at >= ?::timestamptz
         ),
         lines AS (
            SELECT q.buyer, li.product_id FROM qualifying q
              JOIN order_line_items li ON li.order_id = q.id AND li.tenant_id = ? AND li.product_id IS NOT NULL
         )
         SELECT other.product_id, count(DISTINCT other.buyer) AS people
           FROM lines other
          WHERE other.product_id = ANY(?::bigint[])
            AND EXISTS (SELECT 1 FROM lines mine WHERE mine.buyer = other.buyer AND mine.product_id = ?)
          GROUP BY other.product_id`,
        [tenant, ...SALE_STATUSES, since("co_buy"), tenant, neighborIds, anchorId],
    );
    for (const row of buys.rows) out.get(Number(row.product_id))!.co_buy = Number(row.people);
    return out;
}

/** The explain view of one product, or `null` when it is not this shop's (deleted included). */
export async function explainProduct(productId: number, locale: string): Promise<ProductExplain | null> {
    const tenant = tenantParam();
    const anchor = await currentTrx().rawQuery<{ rows: Array<{ id: string | number; status: string }> }>(
        "SELECT id, status FROM products WHERE tenant_id = ? AND id = ? AND deleted_at IS NULL",
        [tenant, productId],
    );
    const anchorRow = anchor.rows[0];
    if (!anchorRow) return null;

    const [stored, picks, exclusions, parents, shown] = [
        await storedLists(productId),
        await loadProductPicks(productId),
        await loadMerchantExclusions(),
        await loadCategoryParents(),
        await productRecLists(productId),
    ];
    const automatic = !exclusions.automaticOff.has(productId);

    /** Every list's items in the order the read path considers them: current picks, then stored entries. */
    const planned = new Map<
        NeighborKind,
        Array<{ id: number; source: NeighborSource | "fallback"; score: number | null; stored: number | null }>
    >();
    const shownOf = new Map<NeighborKind, ProductRecList | null>([
        ["similar", shown.similar],
        ["also_viewed", shown.also_viewed],
        ["goes_with", shown.goes_with],
    ]);
    for (const kind of KINDS) {
        const row = stored.get(NEIGHBOR_KIND[kind]);
        const kindPicks = kind === "similar" ? picks.similar : kind === "goes_with" ? picks.goesWith : [];
        const entries: Array<{ id: number; source: NeighborSource | "fallback"; score: number | null; stored: number | null }> =
            [];
        const seen = new Set<number>();
        const storedIndex = new Map<number, number>();
        row?.neighbor_ids.forEach((id, index) => storedIndex.set(Number(id), index));
        for (const id of kindPicks) {
            if (seen.has(id)) continue;
            seen.add(id);
            const index = storedIndex.get(id);
            entries.push({
                id,
                source: "picked",
                score: index === undefined ? null : (row!.scores[index] ?? null),
                stored: index === undefined ? null : index + 1,
            });
        }
        row?.neighbor_ids.forEach((raw, index) => {
            const id = Number(raw);
            const code = row.sources[index] ?? 0;
            /** A pick the merchant has since removed is no longer a candidate at all. */
            if (seen.has(id) || code === NEIGHBOR_SOURCE.picked) return;
            seen.add(id);
            entries.push({ id, source: SOURCE_NAME.get(code) ?? "content", score: row.scores[index] ?? null, stored: index + 1 });
        });
        const list = shownOf.get(kind);
        if (list && list.kind === kind) {
            list.ids.forEach((id, index) => {
                if (seen.has(id)) return;
                seen.add(id);
                entries.push({ id, source: list.sources[index] ?? "fallback", score: null, stored: null });
            });
        }
        planned.set(kind, entries);
    }

    const allIds = [...new Set([...planned.values()].flatMap((entries) => entries.map((entry) => entry.id)))];
    const [facts, names, evidence, catalog] = [
        await loadCandidateFacts([productId, ...allIds]),
        await productNames([productId, ...allIds], locale),
        await pairEvidence(productId, allIds),
        await loadCatalog(),
    ];
    const content = new ContentModel(catalog, parents);
    const inCatalog = new Set(catalog.map((product) => product.id));
    const anchorFacts = facts.get(productId);

    const lists: ExplainList[] = KINDS.map((kind) => {
        const list = shownOf.get(kind) ?? null;
        const sameKind = list !== null && list.kind === kind;
        const position = new Map((sameKind ? list.ids : []).map((id, index) => [id, index + 1]));
        const items: ExplainItem[] = (planned.get(kind) ?? []).map((entry) => {
            const fact = facts.get(entry.id);
            const status = (): ExplainStatus => {
                if (position.has(entry.id)) return "shown";
                if (!fact) return "missing";
                if (!fact.showable) return "not_showable";
                if (entry.source !== "picked") {
                    const reason = merchantExclusionReason(fact, exclusions, parents);
                    if (reason) return `excluded_${reason}`;
                    if (!automatic) return "automatic_off";
                }
                return "not_shown";
            };
            return {
                product_id: entry.id,
                name: names.get(entry.id) ?? null,
                source: entry.source,
                score: entry.score,
                stored_position: entry.stored,
                shown_position: position.get(entry.id) ?? null,
                status: status(),
                evidence: evidence.get(entry.id) ?? { co_view: 0, co_cart: 0, co_buy: 0 },
                similarity:
                    inCatalog.has(productId) && inCatalog.has(entry.id)
                        ? Math.round(content.similarity(productId, entry.id).attr * 1000) / 1000
                        : null,
            };
        });
        const row = stored.get(NEIGHBOR_KIND[kind]);
        return {
            kind,
            computed_at: iso(row?.computed_at ?? null),
            shown: list ? { kind: list.kind, source: list.source } : null,
            items,
        };
    });

    const state = await currentTrx().rawQuery<{ rows: Array<{ tier: number | null; last_run_at: Date | string | null }> }>(
        "SELECT tier, last_run_at FROM rec_shop_state WHERE tenant_id = ?",
        [tenant],
    );
    return {
        product: { id: productId, name: names.get(productId) ?? null, published: anchorRow.status === "publish" },
        automatic,
        excluded: anchorFacts ? merchantExclusionReason(anchorFacts, exclusions, parents) : null,
        support: Math.max(0, ...[...stored.values()].map((row) => Number(row.support ?? 0))),
        gates: {
            co_view_people: RELATIONS.co_view.minSupport,
            co_cart_people: RELATIONS.co_cart.minSupport,
            co_buy_buyers: RELATIONS.co_buy.minSupport,
            significance: LLR_THRESHOLD,
            also_viewed_min: MIN_ALSO_VIEWED,
        },
        shop: { tier: state.rows[0]?.tier ?? null, last_run_at: iso(state.rows[0]?.last_run_at ?? null) },
        lists,
    };
}
