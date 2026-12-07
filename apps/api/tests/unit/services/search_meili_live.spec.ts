import { test } from "@japa/runner";
import { randomBytes } from "node:crypto";

import { getMeilisearch, resetMeilisearchClient } from "#services/meilisearch";
import type { ProductSearchDocument, SearchEngine, TaxonomySearchDocument } from "#services/search/engine";
import { SearchIndexMissingError } from "#services/search/errors";
import { createMeiliEngine, productIndexName } from "#services/search/meili_engine";
import env from "#start/env";

/**
 * The Meilisearch engine against a real server. Opt-in (never CI): set `MEILISEARCH_LIVE_HOST` and
 * `MEILISEARCH_LIVE_KEY`, e.g. the spin's instance:
 *
 *   MEILISEARCH_LIVE_HOST=http://127.0.0.1:13144 MEILISEARCH_LIVE_KEY=… node ace test --files=tests/unit/services/search_meili_live.spec.ts
 *
 * Every index it creates carries a random prefix and is dropped at the end.
 */
const LIVE_HOST = process.env.MEILISEARCH_LIVE_HOST;
const LIVE_KEY = process.env.MEILISEARCH_LIVE_KEY;
const SKIP = !LIVE_HOST || !LIVE_KEY;
const SKIP_REASON = "set MEILISEARCH_LIVE_HOST + MEILISEARCH_LIVE_KEY to run against a real Meilisearch";

const TENANT_A = 990_001n;
const TENANT_B = 990_002n;

function product(id: number, name: string, extra: Partial<ProductSearchDocument> = {}): ProductSearchDocument {
    return {
        id,
        name_fa: "",
        name_en: name,
        slug_fa: "",
        slug_en: name.replaceAll(" ", "-"),
        sku: `sku-${id}`,
        gtin: "",
        brands: [],
        categories: [],
        tags: [],
        name_aliases: [],
        term_aliases: [],
        in_stock: 1,
        review_count: 0,
        featured: 0,
        generation: 1,
        ...extra,
    };
}

function term(kind: "category" | "brand", id: number, fa: string, en: string): TaxonomySearchDocument {
    return {
        id: `${kind === "category" ? "c" : "b"}${id}`,
        kind,
        ref_id: id,
        name_fa: fa,
        name_en: en,
        slug_fa: "",
        slug_en: en,
        aliases: [],
        product_count: 1,
        generation: 1,
    };
}

test.group("Search engine — live Meilisearch (opt-in)", (group) => {
    const saved = {
        host: env.get("MEILISEARCH_HOST"),
        key: env.get("MEILISEARCH_API_KEY"),
        prefix: env.get("MEILISEARCH_INDEX_PREFIX"),
    };
    let engine: SearchEngine;

    group.setup(async () => {
        if (!LIVE_HOST || !LIVE_KEY) return () => undefined;
        env.set("MEILISEARCH_HOST", LIVE_HOST);
        env.set("MEILISEARCH_API_KEY", LIVE_KEY);
        env.set("MEILISEARCH_INDEX_PREFIX", `japa_${randomBytes(4).toString("hex")}_`);
        resetMeilisearchClient();
        engine = createMeiliEngine()!;
        return async () => {
            await engine.dropTenant(TENANT_A).catch(() => undefined);
            await engine.dropTenant(TENANT_B).catch(() => undefined);
            env.set("MEILISEARCH_HOST", saved.host ?? "");
            env.set("MEILISEARCH_API_KEY", saved.key ?? "");
            env.set("MEILISEARCH_INDEX_PREFIX", saved.prefix ?? "");
            resetMeilisearchClient();
        };
    });

    test("per-tenant indexes, typo tolerance, ranking and isolation", async ({ assert }) => {
        await engine.ensureIndexes(TENANT_A);
        await engine.ensureIndexes(TENANT_B);
        await engine.upsertProducts(
            TENANT_A,
            [
                product(1, "wireless headphones", { in_stock: 0 }),
                product(2, "headphones stand"),
                product(3, "charging cable"),
                product(4, "هدفون بی سیم", { name_en: "" }),
            ],
            true,
        );
        await engine.upsertProducts(TENANT_B, [product(7, "headphones pro")], true);
        await engine.upsertTaxonomy(
            TENANT_A,
            [term("category", 10, "هدفون", "headphones"), term("brand", 11, "سونی", "sony")],
            true,
        );

        assert.deepEqual(
            await engine.searchProductIds(TENANT_A, "headphnes", 10),
            [2, 1],
            "typo forgiven; in-stock ranked first",
        );
        assert.deepEqual(await engine.searchProductIds(TENANT_A, "هدفن", 10), [4], "a Persian typo is forgiven too");
        assert.deepEqual(await engine.searchProductIds(TENANT_B, "headphones", 10), [7], "shop B sees only its own index");
        assert.notInclude(await engine.searchProductIds(TENANT_A, "pro", 10), 7);

        const hits = await engine.suggest(TENANT_A, "headphon", { products: 5, categories: 3, brands: 2 });
        assert.sameMembers(hits.products, [1, 2]);
        assert.deepEqual(hits.categories, [10]);
        assert.deepEqual(hits.brands, []);
        assert.deepEqual((await engine.suggest(TENANT_A, "sony", { products: 5, categories: 3, brands: 2 })).brands, [11]);
    }).skip(SKIP, SKIP_REASON);

    test("prune drops documents of older generations; delete removes ids", async ({ assert }) => {
        await engine.upsertProducts(TENANT_A, [product(20, "fresh lamp", { generation: 5 })], true);
        await engine.pruneOlderThan(TENANT_A, 5, "products");
        assert.deepEqual(await engine.searchProductIds(TENANT_A, "lamp", 10), [20]);
        assert.deepEqual(await engine.searchProductIds(TENANT_A, "headphones", 10), [], "generation 1 documents pruned");
        await engine.deleteProducts(TENANT_A, [20], true);
        assert.deepEqual(await engine.searchProductIds(TENANT_A, "lamp", 10), []);
    }).skip(SKIP, SKIP_REASON);

    test("a missing index is reported as such, not as an outage", async ({ assert }) => {
        const missing = 990_009n;
        assert.isNotNull(getMeilisearch());
        await assert.rejects(() => engine.searchProductIds(missing, "x", 5), SearchIndexMissingError as never);
        assert.match(productIndexName(missing), /^japa_[0-9a-f]{8}_t990009_products$/);
    }).skip(SKIP, SKIP_REASON);
});
