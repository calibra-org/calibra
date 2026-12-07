import logger from "@adonisjs/core/services/logger";

import { currentTrx } from "#services/tenant_context";
import { forEachTenant } from "#services/tenant_runner";

import { aliasSpellings } from "./aliases.js";
import type { ProductSearchDocument, SearchEngine, TaxonomySearchDocument } from "./engine.js";
import { markReady, readyGeneration } from "./state.js";
import { foldSearchText } from "./text.js";

/**
 * Reads the catalog from Postgres and writes it to the tenant's search indexes. Every function runs
 * inside a tenant context (`forEachTenant(…, tenantId)`): reads ride the RLS-scoped tenant
 * transaction, so a document can only ever be built from the tenant's own rows, and the index it
 * goes to is named after that same tenant id. Every query also names the tenant explicitly
 * (`tenant_id = ?`), so isolation does not rest on RLS alone (the test suite, for one, runs as a
 * role that bypasses it).
 */

/** Products per read / write batch of a full reindex. */
const BATCH = 500;

interface ProductRow {
    id: string | number;
    sku: string | null;
    gtin: string | null;
    featured: boolean;
    review_count: number | null;
    listed: boolean;
    in_stock: boolean;
    translations: Array<{ l: string; n: string | null; s: string | null }> | null;
    brands: string[] | null;
    categories: string[] | null;
    tags: string[] | null;
}

/**
 * One query per batch: the product with its names and slugs, the names of its brands, categories
 * and tags (every locale), whether a shopper can buy it (the product-level `stock_status`), and
 * whether it is listed at all (published, not trashed). Unlisted rows come back so the caller can delete their documents.
 */
const PRODUCT_SQL = `
SELECT p.id, p.sku, COALESCE(p.gtin, p.global_unique_id) AS gtin, p.featured, p.review_count,
       (p.status = 'publish' AND p.deleted_at IS NULL) AS listed,
       (p.stock_status <> 'outofstock') AS in_stock,
       (SELECT json_agg(json_build_object('l', t.locale, 'n', t.name, 's', t.slug)) FROM product_translations t WHERE t.product_id = p.id) AS translations,
       (SELECT array_agg(bt.name) FROM product_brand_links bl JOIN product_brand_translations bt ON bt.brand_id = bl.brand_id WHERE bl.product_id = p.id) AS brands,
       (SELECT array_agg(ct.name) FROM product_category_links cl JOIN product_category_translations ct ON ct.category_id = cl.category_id WHERE cl.product_id = p.id) AS categories,
       (SELECT array_agg(tt.name) FROM product_tag_links tl JOIN product_tag_translations tt ON tt.tag_id = tl.tag_id WHERE tl.product_id = p.id) AS tags
  FROM products p`;

function unique(values: Array<string | null> | null | undefined): string[] {
    return [...new Set((values ?? []).map((value) => foldSearchText(value)).filter((value) => value !== ""))];
}

/** A product row → its search document (pure; exported for specs). */
export function productDocument(row: ProductRow, generation: number): ProductSearchDocument {
    const byLocale = new Map((row.translations ?? []).map((t) => [t.l, t]));
    const fa = byLocale.get("fa");
    const en = byLocale.get("en");
    const names = {
        name_fa: foldSearchText(fa?.n),
        name_en: foldSearchText(en?.n),
        slug_fa: foldSearchText(fa?.s?.replaceAll("-", " ")),
        slug_en: foldSearchText(en?.s?.replaceAll("-", " ")),
    };
    const terms = { brands: unique(row.brands), categories: unique(row.categories), tags: unique(row.tags) };
    return {
        id: Number(row.id),
        ...names,
        sku: foldSearchText(row.sku),
        gtin: foldSearchText(row.gtin),
        ...terms,
        name_aliases: aliasSpellings(Object.values(names)),
        term_aliases: aliasSpellings([...terms.brands, ...terms.categories, ...terms.tags]),
        in_stock: row.in_stock ? 1 : 0,
        review_count: Number(row.review_count ?? 0),
        featured: row.featured ? 1 : 0,
        generation,
    };
}

async function loadProducts(tenantId: bigint, ids: number[]): Promise<ProductRow[]> {
    if (ids.length === 0) return [];
    const result = await currentTrx().rawQuery(`${PRODUCT_SQL} WHERE p.tenant_id = ? AND p.id = ANY(?::bigint[])`, [
        String(tenantId),
        ids,
    ]);
    return result.rows as ProductRow[];
}

/**
 * Bring the given products' documents up to date: upsert the listed ones, delete the rest (trashed,
 * drafts, or deleted outright). Must run inside the tenant's context.
 */
export async function indexProducts(engine: SearchEngine, tenantId: bigint, ids: number[], generation: number): Promise<void> {
    const wanted = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))];
    for (let start = 0; start < wanted.length; start += BATCH) {
        const slice = wanted.slice(start, start + BATCH);
        const rows = await loadProducts(tenantId, slice);
        const listed = rows.filter((row) => row.listed);
        const listedIds = new Set(listed.map((row) => Number(row.id)));
        await engine.upsertProducts(
            tenantId,
            listed.map((row) => productDocument(row, generation)),
        );
        await engine.deleteProducts(
            tenantId,
            slice.filter((id) => !listedIds.has(id)),
        );
    }
}

interface TaxonomyRow {
    id: string | number;
    translations: Array<{ l: string; n: string | null; s: string | null }> | null;
    product_count: string | number | null;
}

function taxonomySql(table: "categories" | "brands"): string {
    const [entity, translations, links, key] =
        table === "categories"
            ? ["product_categories", "product_category_translations", "product_category_links", "category_id"]
            : ["product_brands", "product_brand_translations", "product_brand_links", "brand_id"];
    return `
SELECT e.id,
       (SELECT json_agg(json_build_object('l', t.locale, 'n', t.name, 's', t.slug)) FROM ${translations} t WHERE t.${key} = e.id) AS translations,
       (SELECT count(*) FROM ${links} l JOIN products p ON p.id = l.product_id AND p.status = 'publish' AND p.deleted_at IS NULL
         WHERE l.${key} = e.id) AS product_count
  FROM ${entity} e
 WHERE e.tenant_id = ?`;
}

/** A category or brand row → its suggestion document (pure; exported for specs). */
export function taxonomyDocument(kind: "category" | "brand", row: TaxonomyRow, generation: number): TaxonomySearchDocument {
    const byLocale = new Map((row.translations ?? []).map((t) => [t.l, t]));
    const names = {
        name_fa: foldSearchText(byLocale.get("fa")?.n),
        name_en: foldSearchText(byLocale.get("en")?.n),
        slug_fa: foldSearchText(byLocale.get("fa")?.s?.replaceAll("-", " ")),
        slug_en: foldSearchText(byLocale.get("en")?.s?.replaceAll("-", " ")),
    };
    return {
        id: `${kind === "category" ? "c" : "b"}${Number(row.id)}`,
        kind,
        ref_id: Number(row.id),
        ...names,
        aliases: aliasSpellings(Object.values(names)),
        product_count: Number(row.product_count ?? 0),
        generation,
    };
}

/** Rewrite the tenant's whole taxonomy index (categories + brands) and prune the previous generation. */
export async function indexTaxonomy(engine: SearchEngine, tenantId: bigint, generation: number): Promise<void> {
    const trx = currentTrx();
    const categories = (await trx.rawQuery(taxonomySql("categories"), [String(tenantId)])).rows as TaxonomyRow[];
    const brands = (await trx.rawQuery(taxonomySql("brands"), [String(tenantId)])).rows as TaxonomyRow[];
    const documents = [
        ...categories.map((row) => taxonomyDocument("category", row, generation)),
        ...brands.map((row) => taxonomyDocument("brand", row, generation)),
    ].filter((doc) => doc.name_fa !== "" || doc.name_en !== "");
    for (let start = 0; start < documents.length; start += BATCH) {
        await engine.upsertTaxonomy(tenantId, documents.slice(start, start + BATCH), true);
    }
    await engine.pruneOlderThan(tenantId, generation, "taxonomy");
}

/**
 * Full reindex of one tenant inside its context: (re)create the indexes, write every listed product
 * and the taxonomy under a new generation, wait for Meilisearch to apply them, prune documents of
 * older generations, then mark the tenant ready. Searches keep using the previous documents (or
 * Postgres, before the first build) until the end, so a rebuild never serves a half-filled index.
 */
export async function reindexTenant(engine: SearchEngine, tenantId: bigint): Promise<{ products: number; generation: number }> {
    const generation = Date.now();
    await engine.ensureIndexes(tenantId);
    let lastId = 0;
    let products = 0;
    for (;;) {
        const rows = (
            await currentTrx().rawQuery(
                `${PRODUCT_SQL} WHERE p.tenant_id = ? AND p.id > ? AND p.status = 'publish' AND p.deleted_at IS NULL ORDER BY p.id LIMIT ${BATCH}`,
                [String(tenantId), lastId],
            )
        ).rows as ProductRow[];
        if (rows.length === 0) break;
        await engine.upsertProducts(
            tenantId,
            rows.map((row) => productDocument(row, generation)),
            true,
        );
        products += rows.length;
        lastId = Number(rows.at(-1)!.id);
    }
    await engine.pruneOlderThan(tenantId, generation, "products");
    await indexTaxonomy(engine, tenantId, generation);
    await markReady(tenantId, generation);
    logger.info({ tenant_id: String(tenantId), products, generation }, "search: tenant reindexed");
    return { products, generation };
}

/**
 * Apply one coalesced change set for a tenant (the `SearchIndexJob` body): upsert / delete the
 * touched products; a taxonomy change, an explicit `full`, or a tenant whose indexes were never
 * completed gets a full reindex instead.
 */
export async function applySearchChanges(
    engine: SearchEngine,
    tenantId: bigint,
    change: { productIds: number[]; taxonomy: boolean; full?: boolean },
): Promise<void> {
    await forEachTenant(async () => {
        const ready = await readyGeneration(tenantId);
        /**
         * A taxonomy write renames what product documents embed (category / brand / tag names), so it
         * rebuilds the tenant like a first build; both are rare.
         */
        if (change.full || change.taxonomy || ready === null) {
            await reindexTenant(engine, tenantId);
            return;
        }
        const generation = Date.now();
        await indexProducts(engine, tenantId, change.productIds, generation);
    }, Number(tenantId));
}
