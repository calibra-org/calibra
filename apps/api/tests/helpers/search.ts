import type { ProductSearchDocument, SearchEngine, SuggestHits, TaxonomySearchDocument } from "#services/search/engine";
import { SearchIndexMissingError } from "#services/search/errors";

/** One-edit distance check (insert, delete, substitute), enough to stand in for typo tolerance. */
function withinOneEdit(a: string, b: string): boolean {
    if (a === b) return true;
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0;
    let j = 0;
    let edits = 0;
    while (i < a.length && j < b.length) {
        if (a[i] === b[j]) {
            i += 1;
            j += 1;
            continue;
        }
        edits += 1;
        if (edits > 1) return false;
        if (a.length > b.length) i += 1;
        else if (b.length > a.length) j += 1;
        else {
            i += 1;
            j += 1;
        }
    }
    return edits + (a.length - i) + (b.length - j) <= 1;
}

function matches(text: string, query: string): number {
    const words = text.split(/\s+/).filter(Boolean);
    let score = 0;
    for (const token of query.split(/\s+/).filter(Boolean)) {
        if (text.includes(token)) score += 2;
        else if (
            token.length >= 4 &&
            words.some((word) => withinOneEdit(word.slice(0, token.length + 1), token) || withinOneEdit(word, token))
        )
            score += 1;
        else return 0;
    }
    return score;
}

/**
 * In-memory {@link SearchEngine} for specs: one document map per tenant id, substring + one-typo
 * matching, and a call log (which tenant every call addressed) so specs can prove isolation. Set
 * `fail` to make every call throw like an unreachable engine.
 */
export class FakeSearchEngine implements SearchEngine {
    readonly products = new Map<string, Map<number, ProductSearchDocument>>();
    readonly taxonomy = new Map<string, Map<string, TaxonomySearchDocument>>();
    readonly calls: Array<{ method: string; tenantId: string }> = [];
    fail = false;

    private log(method: string, tenantId: bigint): void {
        this.calls.push({ method, tenantId: String(tenantId) });
        if (this.fail) throw new Error("fake engine unreachable");
    }

    private productIndex(tenantId: bigint): Map<number, ProductSearchDocument> {
        const index = this.products.get(String(tenantId));
        if (!index) throw new SearchIndexMissingError(tenantId);
        return index;
    }

    async ensureIndexes(tenantId: bigint): Promise<void> {
        this.log("ensureIndexes", tenantId);
        if (!this.products.has(String(tenantId))) this.products.set(String(tenantId), new Map());
        if (!this.taxonomy.has(String(tenantId))) this.taxonomy.set(String(tenantId), new Map());
    }

    async upsertProducts(tenantId: bigint, documents: ProductSearchDocument[]): Promise<void> {
        this.log("upsertProducts", tenantId);
        const index = this.products.get(String(tenantId)) ?? new Map();
        this.products.set(String(tenantId), index);
        for (const doc of documents) index.set(doc.id, doc);
    }

    async deleteProducts(tenantId: bigint, ids: number[]): Promise<void> {
        this.log("deleteProducts", tenantId);
        for (const id of ids) this.products.get(String(tenantId))?.delete(id);
    }

    async upsertTaxonomy(tenantId: bigint, documents: TaxonomySearchDocument[]): Promise<void> {
        this.log("upsertTaxonomy", tenantId);
        const index = this.taxonomy.get(String(tenantId)) ?? new Map();
        this.taxonomy.set(String(tenantId), index);
        for (const doc of documents) index.set(doc.id, doc);
    }

    async pruneOlderThan(tenantId: bigint, generation: number, scope: "products" | "taxonomy" | "all"): Promise<void> {
        this.log("pruneOlderThan", tenantId);
        if (scope !== "taxonomy") {
            for (const [id, doc] of this.products.get(String(tenantId)) ?? []) {
                if (doc.generation < generation) this.products.get(String(tenantId))!.delete(id);
            }
        }
        if (scope !== "products") {
            for (const [id, doc] of this.taxonomy.get(String(tenantId)) ?? []) {
                if (doc.generation < generation) this.taxonomy.get(String(tenantId))!.delete(id);
            }
        }
    }

    async searchProductIds(tenantId: bigint, query: string, limit: number): Promise<number[]> {
        this.log("searchProductIds", tenantId);
        return [...this.productIndex(tenantId).values()]
            .map((doc) => ({
                doc,
                score: matches(
                    [
                        doc.name_fa,
                        doc.name_en,
                        ...doc.name_aliases,
                        doc.sku,
                        ...doc.brands,
                        ...doc.categories,
                        ...doc.tags,
                        ...doc.term_aliases,
                    ].join(" "),
                    query,
                ),
            }))
            .filter((hit) => hit.score > 0)
            .sort((a, b) => b.score - a.score || b.doc.in_stock - a.doc.in_stock || b.doc.review_count - a.doc.review_count)
            .slice(0, limit)
            .map((hit) => hit.doc.id);
    }

    async suggest(
        tenantId: bigint,
        query: string,
        limits: { products: number; categories: number; brands: number },
    ): Promise<SuggestHits> {
        const products = await this.searchProductIds(tenantId, query, limits.products);
        const terms = [...(this.taxonomy.get(String(tenantId))?.values() ?? [])].filter(
            (doc) => matches([doc.name_fa, doc.name_en, ...doc.aliases].join(" "), query) > 0,
        );
        return {
            products,
            categories: terms
                .filter((doc) => doc.kind === "category")
                .slice(0, limits.categories)
                .map((doc) => doc.ref_id),
            brands: terms
                .filter((doc) => doc.kind === "brand")
                .slice(0, limits.brands)
                .map((doc) => doc.ref_id),
        };
    }

    async dropTenant(tenantId: bigint): Promise<void> {
        this.log("dropTenant", tenantId);
        this.products.delete(String(tenantId));
        this.taxonomy.delete(String(tenantId));
    }

    /** Ids of every product document in a tenant's index. */
    productIds(tenantId: number | bigint): number[] {
        return [...(this.products.get(String(tenantId))?.keys() ?? [])].sort((a, b) => a - b);
    }
}
