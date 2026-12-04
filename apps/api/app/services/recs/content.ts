import { foldSearchText } from "#services/search/text";

/**
 * Content similarity from the catalog the shop already keeps (`docs/recommendations.md` §4.5, D7).
 * No model, no embeddings (Phase 3 is not approved): category tree, title words, attribute terms and
 * tags, price and brand. Pure: the caller loads one {@link ContentProduct} per product.
 *
 * ```
 * attr(i, j) = 0.30 · tree + 0.25 · title + 0.20 · terms + 0.15 · price + 0.10 · brand
 *
 * tree  = depth(lowest common category) / max(depth_i, depth_j)        1 = the same leaf category
 * title = TF-IDF cosine of the folded fa + en name words (the shop's catalog is the vocabulary)
 * terms = Σ idf over shared attribute terms and tags / Σ idf over either product's terms and tags
 * price = 2^(−|log2(p_i / p_j)|)                                       1 at equal price, 0.5 at double
 * brand = 1 if they share a brand
 *
 * alternative(i, j) = attr ≥ 0.6, or the same leaf category and title ≥ 0.5
 * ```
 *
 * Candidates for an anchor sit under the same parent category (its leaf categories' parents, or the
 * leaf itself at the root), at most {@link MAX_CANDIDATES}. Alternatives (substitutes) and complements
 * are told apart by this similarity, never by the leaf category alone: a coarse tree puts a phone and
 * its case in one leaf.
 */

export const CONTENT_WEIGHTS = { tree: 0.3, title: 0.25, terms: 0.2, price: 0.15, brand: 0.1 } as const;
/** attr(i, j) at or above this makes j an alternative to i. */
export const ALTERNATIVE_ATTR = 0.6;
/** ... or the same leaf category and a title similarity at or above this. */
export const ALTERNATIVE_SAME_LEAF_TITLE = 0.5;
/** Candidates scored per anchor. */
export const MAX_CANDIDATES = 500;
/** Content neighbours kept per product. */
export const CONTENT_PER_ITEM = 30;
/** A candidate needs at least this similarity to enter a content list (an unrelated item is not "similar"). */
export const MIN_CONTENT_SCORE = 0.2;

export interface ContentProduct {
    id: number;
    /** The product's own (leaf) category links. */
    categories: number[];
    brands: number[];
    /** The effective price in minor units; `null` / 0 when unknown. */
    price: number | null;
    /** The fa + en names (folded and tokenized here). */
    names: string[];
    /** Attribute term ids and tag ids, as opaque keys (`t:12`, `g:4`). */
    terms: string[];
}

/** Word tokens of a product name, folded like the search documents (`foldSearchText`). */
export function titleTokens(names: ReadonlyArray<string>): string[] {
    const tokens: string[] = [];
    for (const name of names) {
        for (const token of foldSearchText(name).split(/[^\p{L}\p{N}]+/u)) {
            if (token.length >= 2 || /^\p{N}+$/u.test(token)) tokens.push(token);
        }
    }
    return tokens;
}

/** Root-first category chains, memoized per parents map (a nightly run compares millions of pairs). */
const chains = new WeakMap<ReadonlyMap<number, number | null>, Map<number, number[]>>();

/** The category's root-first chain (its length is the depth in levels, a root is 1), cycle-safe. */
function chainOf(categoryId: number, parents: ReadonlyMap<number, number | null>): number[] {
    let memo = chains.get(parents);
    if (!memo) {
        memo = new Map();
        chains.set(parents, memo);
    }
    const known = memo.get(categoryId);
    if (known) return known;
    const chain: number[] = [];
    const seen = new Set<number>();
    let current: number | null | undefined = categoryId;
    while (current !== null && current !== undefined && !seen.has(current)) {
        chain.push(current);
        seen.add(current);
        current = parents.get(current) ?? null;
    }
    chain.reverse();
    memo.set(categoryId, chain);
    return chain;
}

/** tree(i, j): the best depth(LCA) / max(depth) over the two products' category pairs. */
export function treeSimilarity(
    a: ReadonlyArray<number>,
    b: ReadonlyArray<number>,
    parents: ReadonlyMap<number, number | null>,
): number {
    let best = 0;
    for (const x of a) {
        const cx = chainOf(x, parents);
        for (const y of b) {
            const cy = chainOf(y, parents);
            let common = 0;
            while (common < cx.length && common < cy.length && cx[common] === cy[common]) common += 1;
            const value = common / Math.max(cx.length, cy.length);
            if (value > best) best = value;
        }
    }
    return best;
}

/** price(i, j) = 2^(−|log2(p_i / p_j)|); 0 when either price is unknown. */
export function priceSimilarity(a: number | null, b: number | null): number {
    if (!a || !b || a <= 0 || b <= 0) return 0;
    return 2 ** -Math.abs(Math.log2(a / b));
}

/** The parent group an anchor's candidates come from: each leaf's parent, or the leaf itself at the root. */
export function candidateGroups(categories: ReadonlyArray<number>, parents: ReadonlyMap<number, number | null>): number[] {
    return [...new Set(categories.map((category) => parents.get(category) ?? category))];
}

export interface ContentNeighbor {
    id: number;
    score: number;
    alternative: boolean;
}

interface Prepared {
    product: ContentProduct;
    /** TF-IDF weights of the title tokens, L2-normalized. */
    title: Map<string, number>;
    terms: Set<string>;
    groups: number[];
    /** The product's own (leaf) categories. */
    leafSet: Set<number>;
}

/**
 * The shop's content model: the vocabulary (document frequencies of title words and terms), each
 * product's prepared features and the parent-group index. Build once per nightly run.
 */
export class ContentModel {
    readonly parents: ReadonlyMap<number, number | null>;
    private readonly prepared = new Map<number, Prepared>();
    private readonly termIdf = new Map<string, number>();
    private readonly byGroup = new Map<number, number[]>();
    private readonly ungrouped: number[] = [];

    constructor(products: ReadonlyArray<ContentProduct>, parents: ReadonlyMap<number, number | null>) {
        this.parents = parents;
        const n = Math.max(1, products.length);
        const titleDf = new Map<string, number>();
        const termDf = new Map<string, number>();
        const tokensOf = new Map<number, string[]>();
        for (const product of products) {
            const tokens = titleTokens(product.names);
            tokensOf.set(product.id, tokens);
            for (const token of new Set(tokens)) titleDf.set(token, (titleDf.get(token) ?? 0) + 1);
            for (const term of new Set(product.terms)) termDf.set(term, (termDf.get(term) ?? 0) + 1);
        }
        const idf = (df: number) => Math.log((n + 1) / (df + 1)) + 1;
        for (const [term, df] of termDf) this.termIdf.set(term, idf(df));

        for (const product of products) {
            const counts = new Map<string, number>();
            for (const token of tokensOf.get(product.id) ?? []) counts.set(token, (counts.get(token) ?? 0) + 1);
            const title = new Map<string, number>();
            let norm = 0;
            for (const [token, tf] of counts) {
                const weight = tf * idf(titleDf.get(token) ?? 1);
                title.set(token, weight);
                norm += weight * weight;
            }
            norm = Math.sqrt(norm);
            if (norm > 0) for (const [token, weight] of title) title.set(token, weight / norm);
            const groups = candidateGroups(product.categories, parents);
            this.prepared.set(product.id, {
                product,
                title,
                terms: new Set(product.terms),
                groups,
                leafSet: new Set(product.categories),
            });
            if (groups.length === 0) this.ungrouped.push(product.id);
            for (const group of groups) {
                const members = this.byGroup.get(group) ?? [];
                members.push(product.id);
                this.byGroup.set(group, members);
            }
        }
    }

    has(id: number): boolean {
        return this.prepared.has(id);
    }

    /** The components and the weighted attr(i, j) of two known products. */
    similarity(i: number, j: number): { attr: number; tree: number; title: number; terms: number; price: number; brand: number } {
        const a = this.prepared.get(i);
        const b = this.prepared.get(j);
        if (!a || !b) return { attr: 0, tree: 0, title: 0, terms: 0, price: 0, brand: 0 };
        const tree = treeSimilarity(a.product.categories, b.product.categories, this.parents);
        let title = 0;
        const [small, large] = a.title.size <= b.title.size ? [a.title, b.title] : [b.title, a.title];
        for (const [token, weight] of small) title += weight * (large.get(token) ?? 0);
        title = Math.min(1, title);
        let shared = 0;
        let union = 0;
        for (const term of a.terms) {
            const weight = this.termIdf.get(term) ?? 0;
            union += weight;
            if (b.terms.has(term)) shared += weight;
        }
        for (const term of b.terms) if (!a.terms.has(term)) union += this.termIdf.get(term) ?? 0;
        const terms = union > 0 ? shared / union : 0;
        const price = priceSimilarity(a.product.price, b.product.price);
        const brand = a.product.brands.some((x) => b.product.brands.includes(x)) ? 1 : 0;
        const attr =
            CONTENT_WEIGHTS.tree * tree +
            CONTENT_WEIGHTS.title * title +
            CONTENT_WEIGHTS.terms * terms +
            CONTENT_WEIGHTS.price * price +
            CONTENT_WEIGHTS.brand * brand;
        return { attr, tree, title, terms, price, brand };
    }

    /** alternative(i, j) (§4.5): a substitute rather than a complement. */
    isAlternative(i: number, j: number, known?: { attr: number; title: number }): boolean {
        const s = known ?? this.similarity(i, j);
        if (s.attr >= ALTERNATIVE_ATTR) return true;
        const a = this.prepared.get(i);
        const b = this.prepared.get(j);
        if (!a || !b) return false;
        const sameLeaf = a.product.categories.some((category) => b.leafSet.has(category));
        return sameLeaf && s.title >= ALTERNATIVE_SAME_LEAF_TITLE;
    }

    /**
     * The anchor's candidates: the members of its parent groups (uncategorised products compare with
     * other uncategorised ones). Above {@link MAX_CANDIDATES}, the ones sharing the most title words,
     * then the closest in price, are kept.
     */
    candidates(anchor: number): number[] {
        const a = this.prepared.get(anchor);
        if (!a) return [];
        const pool = new Set<number>();
        if (a.groups.length === 0) for (const id of this.ungrouped) pool.add(id);
        for (const group of a.groups) for (const id of this.byGroup.get(group) ?? []) pool.add(id);
        pool.delete(anchor);
        const ids = [...pool];
        if (ids.length <= MAX_CANDIDATES) return ids;
        const shared = (id: number) => {
            const other = this.prepared.get(id)!;
            let count = 0;
            for (const token of a.title.keys()) if (other.title.has(token)) count += 1;
            return count;
        };
        return ids
            .map((id) => ({
                id,
                shared: shared(id),
                price: priceSimilarity(a.product.price, this.prepared.get(id)!.product.price),
            }))
            .sort((x, y) => y.shared - x.shared || y.price - x.price || x.id - y.id)
            .slice(0, MAX_CANDIDATES)
            .map((entry) => entry.id);
    }

    /** The anchor's content list: candidates by attr, at least {@link MIN_CONTENT_SCORE}, top `limit`. */
    neighbors(anchor: number, limit: number = CONTENT_PER_ITEM, allowed?: ReadonlySet<number>): ContentNeighbor[] {
        const scored: ContentNeighbor[] = [];
        for (const id of this.candidates(anchor)) {
            if (allowed && !allowed.has(id)) continue;
            const similarity = this.similarity(anchor, id);
            if (similarity.attr < MIN_CONTENT_SCORE) continue;
            scored.push({ id, score: similarity.attr, alternative: this.isAlternative(anchor, id, similarity) });
        }
        scored.sort((x, y) => y.score - x.score || x.id - y.id);
        return scored.slice(0, limit);
    }
}
