import app from "@adonisjs/core/services/app";

import { CacheInvalidation } from "#services/cache_invalidation";
import { buildProductLists, NEIGHBOR_KIND, NEIGHBOR_SOURCE } from "#services/recs/blend";
import { ContentModel } from "#services/recs/content";
import { eligibleProducts } from "#services/recs/neighbors";
import { loadCategoryParents, loadMerchantExclusions } from "#services/recs/rerank";
import { loadCatalog, loadMerchantPicks } from "#services/recs/signals";
import { TenantCoalescer } from "#services/tenant_coalescer";
import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * `recs-content` (`docs/recommendations.md` §4.10, §6.4): a saved product gets a content list within
 * about a minute instead of waiting for the night. Product writes queue their ids after commit
 * (`CacheInvalidation.productChanged`); per shop they coalesce for {@link CONTENT_WINDOW_MS} into one
 * `RecsContentJob` on the `recs` queue. The job only fills lists that hold no behaviour yet (merchant
 * picks and content): a list with behavioural neighbours is the nightly run's to rewrite.
 */

/** The per-shop merge window. */
export const CONTENT_WINDOW_MS = 30_000;
/** More saves than this in one window (an import) wait for the nightly run. */
export const CONTENT_MAX_PRODUCTS = 50;

const BEHAVIOUR_SOURCES = new Set<number>([NEIGHBOR_SOURCE.co_view, NEIGHBOR_SOURCE.co_cart, NEIGHBOR_SOURCE.co_buy]);

/** Off under Japa unless a spec turns it on (a timer must not fire into another spec's database). */
let enabled = !app.inTest;

export function setRecsContentSync(on: boolean): void {
    enabled = on;
}

const coalescer = new TenantCoalescer<Set<number>>({
    name: "recs content",
    windowMs: () => CONTENT_WINDOW_MS,
    empty: () => new Set<number>(),
    merge: (into, next) => {
        for (const id of next) into.add(id);
        return into;
    },
    flush: async (tenantId, ids) => {
        if (ids.size === 0 || ids.size > CONTENT_MAX_PRODUCTS) return;
        const { default: RecsContentJob } = await import("#jobs/recs_content_job");
        await RecsContentJob.dispatch({ tenantId, productIds: [...ids] });
    },
});

/** Queue saved products for a content list (call after commit). */
export function queueRecsContent(tenantId: string | number | bigint, productIds: ReadonlyArray<number | bigint>): void {
    if (!enabled || productIds.length === 0) return;
    coalescer.add(tenantId, new Set(productIds.map(Number)));
}

/** Flush every pending window now and wait (specs, commands). */
export function drainRecsContent(): Promise<void> {
    return coalescer.drain();
}

/**
 * Write content lists for the given products of the current shop (RLS-scoped). Returns how many
 * lists were written.
 */
export async function refreshContentLists(productIds: ReadonlyArray<number>, now: Date = new Date()): Promise<number> {
    const trx = currentTrx();
    const tenantId = currentTenantId();
    const tenant = String(tenantId);
    const wanted = new Set(productIds);
    if (wanted.size === 0) return 0;

    const catalog = await loadCatalog();
    const parents = await loadCategoryParents();
    const picks = await loadMerchantPicks();
    const exclusions = await loadMerchantExclusions();
    const content = new ContentModel(catalog, parents);
    const eligible = eligibleProducts(catalog, exclusions, parents);
    const showable = new Set(catalog.filter((product) => product.showable).map((product) => product.id));

    const stored = await trx.rawQuery<{ rows: Array<{ product_id: string | number; kind: number; sources: number[] }> }>(
        "SELECT product_id, kind, sources FROM product_neighbors WHERE tenant_id = ? AND product_id = ANY(?::bigint[])",
        [tenant, [...wanted]],
    );
    const behavioural = new Set(
        stored.rows
            .filter((row) => row.sources.some((source) => BEHAVIOUR_SOURCES.has(Number(source))))
            .map((row) => `${Number(row.product_id)}:${row.kind}`),
    );

    const writes: Array<Record<string, unknown>> = [];
    const changed = new Set<number>();
    for (const product of catalog) {
        if (!wanted.has(product.id) || !product.listed) continue;
        const id = product.id;
        const similarPicks = (picks.similar.get(id) ?? []).filter((pick) => showable.has(pick));
        const goesWithPicks = (picks.goesWith.get(id) ?? []).filter((pick) => showable.has(pick));
        const lists = buildProductLists({
            productId: id,
            support: 0,
            coView: [],
            coCart: [],
            coBuy: [],
            content: content.neighbors(id, undefined, eligible),
            similarPicks,
            goesWithPicks,
            eligible: new Set([...eligible, ...similarPicks, ...goesWithPicks]),
            attr: (j) => content.similarity(id, j).attr,
            isAlternative: (j) => content.isAlternative(id, j),
            automaticOff: exclusions.automaticOff.has(id),
        });
        for (const list of lists) {
            const code = NEIGHBOR_KIND[list.kind];
            if (behavioural.has(`${id}:${code}`)) continue;
            writes.push({
                product_id: id,
                kind: code,
                neighbor_ids: list.entries.map((entry) => entry.id),
                scores: list.entries.map((entry) => Math.round(entry.score * 1e6) / 1e6),
                sources: list.entries.map((entry) => NEIGHBOR_SOURCE[entry.source]),
            });
            changed.add(id);
        }
    }
    if (writes.length > 0) {
        await trx.rawQuery(
            `INSERT INTO product_neighbors (tenant_id, product_id, kind, neighbor_ids, scores, sources, support, computed_at)
             SELECT ?::bigint, x.product_id, x.kind, x.neighbor_ids, x.scores, x.sources, 0, ?::timestamptz
               FROM jsonb_to_recordset(?::jsonb)
                    AS x(product_id bigint, kind smallint, neighbor_ids bigint[], scores real[], sources smallint[])
             ON CONFLICT (tenant_id, product_id, kind) DO UPDATE SET
                neighbor_ids = EXCLUDED.neighbor_ids, scores = EXCLUDED.scores, sources = EXCLUDED.sources,
                computed_at = EXCLUDED.computed_at`,
            [tenant, now, JSON.stringify(writes)],
        );
        await CacheInvalidation.neighborsChanged(tenantId, [...changed], trx);
    }
    return writes.length;
}
