import { createHash } from "node:crypto";

import { CacheInvalidation } from "#services/cache_invalidation";
import {
    buildProductLists,
    listChanged,
    NEIGHBOR_KIND,
    NEIGHBOR_KINDS,
    NEIGHBOR_SOURCE,
    type NeighborKind,
    type ProductList,
} from "#services/recs/blend";
import { ContentModel } from "#services/recs/content";
import { buildCooccurrence, type Basket, type CooccurrenceResult, RELATIONS } from "#services/recs/cooccurrence";
import {
    loadCategoryParents,
    loadMerchantExclusions,
    type MerchantExclusions,
    merchantExclusionReason,
} from "#services/recs/rerank";
import {
    buyerBaskets,
    type CatalogProduct,
    loadCartBaskets,
    loadCatalog,
    loadMerchantPicks,
    loadOrders,
    loadViewSessions,
    relationWindow,
    sessionBasket,
} from "#services/recs/signals";
import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * `recs-neighbors`: the nightly per-shop build of the precomputed neighbour lists
 * (`docs/recommendations.md` §4.4–§4.6, §6.4–§6.5; D5–D7). For each listed product:
 *
 * - `similar` (W1): merchant "similar" picks, then co-view blended with content similarity per product;
 * - `also_viewed` (W2): the gated co-view list, stored only with at least 4 items;
 * - `goes_with` (W3, W12): merchant "goes with" picks, then gated co-buy, then gated co-cart, with
 *   alternatives dropped.
 *
 * Runs under the shop's RLS context (`forEachTenant` on `raayti_app`). It is skipped when its inputs
 * are unchanged since the last run (`rec_shop_state.inputs_hash`, re-forced weekly so time decay and
 * window edges still land), rewrites only the lists whose displayed top changed (hysteresis), and
 * busts the changed products' `recs` tags after commit (one coarse tag above 200).
 */

/** Above this many changed products one night sends one coarse bust instead of per-product tags (§6.4). */
export const COARSE_BUST_ABOVE = 200;
/** Rows per upsert statement. */
const WRITE_CHUNK = 500;

export interface NeighborInputs {
    catalog: ReadonlyArray<CatalogProduct>;
    parents: ReadonlyMap<number, number | null>;
    coViewBaskets: ReadonlyArray<Basket>;
    coCartBaskets: ReadonlyArray<Basket>;
    coBuyBaskets: ReadonlyArray<Basket>;
    similarPicks: ReadonlyMap<number, ReadonlyArray<number>>;
    goesWithPicks: ReadonlyMap<number, ReadonlyArray<number>>;
    exclusions: MerchantExclusions;
}

export interface NeighborModel {
    coView: CooccurrenceResult;
    coCart: CooccurrenceResult;
    coBuy: CooccurrenceResult;
    content: ContentModel;
    /** Products a list may show: showable and not merchant-excluded. */
    eligible: Set<number>;
    /** Products that are published, visible, sellable and priced (merchant picks need only this). */
    showable: Set<number>;
    /** Every listed product's lists. */
    lists: Map<number, ProductList[]>;
}

/** Products a list may show: showable, not excluded by the merchant (by product, category or brand). */
export function eligibleProducts(
    catalog: ReadonlyArray<CatalogProduct>,
    exclusions: MerchantExclusions,
    parents: ReadonlyMap<number, number | null>,
): Set<number> {
    const eligible = new Set<number>();
    for (const product of catalog) {
        if (!product.showable) continue;
        if (merchantExclusionReason(product, exclusions, parents) !== null) continue;
        eligible.add(product.id);
    }
    return eligible;
}

/** Build every listed product's lists from loaded inputs (pure; the harness reuses it). */
export function computeNeighborModel(inputs: NeighborInputs): NeighborModel {
    const coView = buildCooccurrence(inputs.coViewBaskets, { minSupport: RELATIONS.co_view.minSupport });
    const coCart = buildCooccurrence(inputs.coCartBaskets, { minSupport: RELATIONS.co_cart.minSupport });
    const coBuy = buildCooccurrence(inputs.coBuyBaskets, { minSupport: RELATIONS.co_buy.minSupport });
    const content = new ContentModel(inputs.catalog, inputs.parents);
    const eligible = eligibleProducts(inputs.catalog, inputs.exclusions, inputs.parents);
    const showable = new Set(inputs.catalog.filter((product) => product.showable).map((product) => product.id));

    const lists = new Map<number, ProductList[]>();
    for (const product of inputs.catalog) {
        if (!product.listed) continue;
        const id = product.id;
        /** Merchant picks only need to be showable (an explicit pick beats an automatic exclusion). */
        const pickable = (ids: ReadonlyArray<number> | undefined) => (ids ?? []).filter((pick) => showable.has(pick));
        const similarPicks = pickable(inputs.similarPicks.get(id));
        const goesWithPicks = pickable(inputs.goesWithPicks.get(id));
        const allowed = new Set([...eligible, ...similarPicks, ...goesWithPicks]);
        const attrCache = new Map<number, { attr: number; title: number }>();
        const sim = (j: number) => {
            let known = attrCache.get(j);
            if (!known) {
                known = content.similarity(id, j);
                attrCache.set(j, known);
            }
            return known;
        };
        const built = buildProductLists({
            productId: id,
            support: coView.support.get(id) ?? 0,
            coView: coView.neighbors.get(id) ?? [],
            coCart: coCart.neighbors.get(id) ?? [],
            coBuy: coBuy.neighbors.get(id) ?? [],
            content: content.neighbors(id, undefined, eligible),
            similarPicks,
            goesWithPicks,
            eligible: allowed,
            attr: (j) => sim(j).attr,
            isAlternative: (j) => content.isAlternative(id, j, sim(j)),
            automaticOff: inputs.exclusions.automaticOff.has(id),
        });
        if (built.length > 0) lists.set(id, built);
    }
    return { coView, coCart, coBuy, content, eligible, showable, lists };
}

/** Load every input of one shop's run, as of `now`. */
export async function loadNeighborInputs(now: Date): Promise<NeighborInputs> {
    const [catalog, parents, picks, exclusions] = [
        await loadCatalog(),
        await loadCategoryParents(),
        await loadMerchantPicks(),
        await loadMerchantExclusions(),
    ];
    const sessions = await loadViewSessions(relationWindow("co_view", now));
    const carts = await loadCartBaskets(relationWindow("co_cart", now), now);
    const orders = await loadOrders(relationWindow("co_buy", now));
    return {
        catalog,
        parents,
        coViewBaskets: sessions.map((session) => sessionBasket(session, now)),
        coCartBaskets: carts,
        coBuyBaskets: buyerBaskets(orders, now),
        similarPicks: picks.similar,
        goesWithPicks: picks.goesWith,
        exclusions,
    };
}

/** ISO-like week number: part of the inputs hash, so a quiet shop is still rebuilt weekly. */
function weekOf(now: Date): string {
    return String(Math.floor(now.getTime() / (7 * 86_400_000)));
}

/** A digest of everything a run reads (basket contents, catalog, picks, exclusions), never of decayed weights. */
export function inputsHash(inputs: NeighborInputs, now: Date): Buffer {
    const hash = createHash("sha256");
    hash.update(`v1|${weekOf(now)}|`);
    for (const product of inputs.catalog) {
        hash.update(
            `p${product.id}:${product.listed ? 1 : 0}${product.showable ? 1 : 0}:${product.price ?? ""}:` +
                `${product.categories.join(",")}:${product.brands.join(",")}:${product.terms.join(",")}:${product.names.join("|")};`,
        );
    }
    for (const [child, parent] of inputs.parents) hash.update(`c${child}>${parent ?? ""};`);
    for (const [label, baskets] of [
        ["v", inputs.coViewBaskets],
        ["k", inputs.coCartBaskets],
        ["b", inputs.coBuyBaskets],
    ] as const) {
        for (const basket of baskets) {
            hash.update(`${label}${basket.owner}:${basket.items.map((item) => `${item.productId}*${item.weight}`).join(",")};`);
        }
    }
    for (const [label, picks] of [
        ["u", inputs.similarPicks],
        ["x", inputs.goesWithPicks],
    ] as const) {
        for (const [id, list] of picks) hash.update(`${label}${id}:${list.join(",")};`);
    }
    for (const set of [
        inputs.exclusions.productIds,
        inputs.exclusions.categoryIds,
        inputs.exclusions.brandIds,
        inputs.exclusions.automaticOff,
    ]) {
        hash.update(`e${[...set].sort((a, b) => a - b).join(",")};`);
    }
    return hash.digest();
}

export interface NeighborRunResult {
    tenantId: number;
    /** The inputs were unchanged since the last run: nothing was computed or written. */
    skipped: boolean;
    products: number;
    listsWritten: number;
    listsDeleted: number;
    /** Products whose lists changed (their `recs` tags were busted). */
    productsChanged: number;
    pairs: { co_view: number; co_cart: number; co_buy: number };
}

interface StoredRow {
    product_id: string | number;
    kind: number;
    neighbor_ids: Array<string | number>;
    sources: number[];
}

const KIND_BY_CODE = new Map<number, NeighborKind>(NEIGHBOR_KINDS.map((kind) => [NEIGHBOR_KIND[kind], kind]));

/**
 * One shop's nightly neighbour build (see the module comment). `force` ignores the inputs hash
 * (`node ace recs:run --force`, the post-restore rebuild).
 */
export async function runShopNeighbors(now: Date = new Date(), options: { force?: boolean } = {}): Promise<NeighborRunResult> {
    const trx = currentTrx();
    const tenantId = currentTenantId();
    const tenant = String(tenantId);

    const inputs = await loadNeighborInputs(now);
    const digest = inputsHash(inputs, now);
    const state = await trx.rawQuery<{ rows: Array<{ inputs_hash: Buffer | null }> }>(
        "SELECT inputs_hash FROM rec_shop_state WHERE tenant_id = ?",
        [tenant],
    );
    const empty = { tenantId: Number(tenantId), products: 0, listsWritten: 0, listsDeleted: 0, productsChanged: 0 };
    if (!options.force && state.rows[0]?.inputs_hash && Buffer.compare(state.rows[0].inputs_hash, digest) === 0) {
        return { ...empty, skipped: true, pairs: { co_view: 0, co_cart: 0, co_buy: 0 } };
    }

    const model = computeNeighborModel(inputs);

    const stored = await trx.rawQuery<{ rows: StoredRow[] }>(
        "SELECT product_id, kind, neighbor_ids, sources FROM product_neighbors WHERE tenant_id = ?",
        [tenant],
    );
    const previous = new Map<string, { ids: number[]; sources: number[] }>();
    for (const row of stored.rows) {
        previous.set(`${Number(row.product_id)}:${row.kind}`, {
            ids: row.neighbor_ids.map(Number),
            sources: row.sources.map(Number),
        });
    }

    const writes: Array<{
        product_id: number;
        kind: number;
        neighbor_ids: number[];
        scores: number[];
        sources: number[];
        support: number;
    }> = [];
    const deletes: Array<{ productId: number; kind: number }> = [];
    const changedProducts = new Set<number>();
    const seenKeys = new Set<string>();

    for (const [productId, lists] of model.lists) {
        for (const list of lists) {
            const code = NEIGHBOR_KIND[list.kind];
            const key = `${productId}:${code}`;
            seenKeys.add(key);
            if (!listChanged(previous.get(key) ?? null, list.entries, model.showable)) continue;
            writes.push({
                product_id: productId,
                kind: code,
                neighbor_ids: list.entries.map((entry) => entry.id),
                scores: list.entries.map((entry) => Math.round(entry.score * 1e6) / 1e6),
                sources: list.entries.map((entry) => NEIGHBOR_SOURCE[entry.source]),
                support: model.coView.support.get(productId) ?? 0,
            });
            changedProducts.add(productId);
        }
    }
    for (const key of previous.keys()) {
        if (seenKeys.has(key)) continue;
        const [productId, kind] = key.split(":").map(Number) as [number, number];
        if (!KIND_BY_CODE.has(kind)) continue;
        deletes.push({ productId, kind });
        changedProducts.add(productId);
    }

    for (let start = 0; start < writes.length; start += WRITE_CHUNK) {
        const chunk = writes.slice(start, start + WRITE_CHUNK);
        await trx.rawQuery(
            `INSERT INTO product_neighbors (tenant_id, product_id, kind, neighbor_ids, scores, sources, support, computed_at)
             SELECT ?::bigint, x.product_id, x.kind, x.neighbor_ids, x.scores, x.sources, x.support, ?::timestamptz
               FROM jsonb_to_recordset(?::jsonb)
                    AS x(product_id bigint, kind smallint, neighbor_ids bigint[], scores real[], sources smallint[], support int)
             ON CONFLICT (tenant_id, product_id, kind) DO UPDATE SET
                neighbor_ids = EXCLUDED.neighbor_ids, scores = EXCLUDED.scores, sources = EXCLUDED.sources,
                support = EXCLUDED.support, computed_at = EXCLUDED.computed_at`,
            [tenant, now, JSON.stringify(chunk)],
        );
    }
    if (deletes.length > 0) {
        await trx.rawQuery(
            `DELETE FROM product_neighbors n
              USING jsonb_to_recordset(?::jsonb) AS d(product_id bigint, kind smallint)
              WHERE n.tenant_id = ? AND n.product_id = d.product_id AND n.kind = d.kind`,
            [JSON.stringify(deletes.map((entry) => ({ product_id: entry.productId, kind: entry.kind }))), tenant],
        );
    }

    const counts = {
        neighbors: {
            baskets: { co_view: model.coView.baskets, co_cart: model.coCart.baskets, co_buy: model.coBuy.baskets },
            pairs: { co_view: model.coView.pairsKept, co_cart: model.coCart.pairsKept, co_buy: model.coBuy.pairsKept },
            products_with_lists: model.lists.size,
            lists_written: writes.length,
            lists_deleted: deletes.length,
        },
    };
    await trx.rawQuery(
        `INSERT INTO rec_shop_state (tenant_id, counts, inputs_hash) VALUES (?, ?::jsonb, ?)
         ON CONFLICT (tenant_id) DO UPDATE SET counts = rec_shop_state.counts || EXCLUDED.counts, inputs_hash = EXCLUDED.inputs_hash`,
        [tenant, JSON.stringify(counts), digest],
    );

    await CacheInvalidation.neighborsChanged(tenantId, [...changedProducts], trx, COARSE_BUST_ABOVE);

    return {
        tenantId: Number(tenantId),
        skipped: false,
        products: model.lists.size,
        listsWritten: writes.length,
        listsDeleted: deletes.length,
        productsChanged: changedProducts.size,
        pairs: { co_view: model.coView.pairsKept, co_cart: model.coCart.pairsKept, co_buy: model.coBuy.pairsKept },
    };
}
