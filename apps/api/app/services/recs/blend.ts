import type { ContentNeighbor } from "#services/recs/content";
import type { Neighbor } from "#services/recs/cooccurrence";

/**
 * Per-product neighbour lists (`docs/recommendations.md` §4.4–§4.6, D6, D7). Pure: the caller hands
 * in the relation lists, the content list and the merchant's picks; this module blends and writes
 * nothing.
 *
 * ```
 * similar(i)  = merchant "similar" picks (their order), then candidates j ranked by
 *               w_i · rank_cf(i, j) + (1 − w_i) · rank_content(i, j)
 * w_i         = s_i / (s_i + k)      s_i = distinct visitors who viewed i together with another product; k = 20
 * rank_x(i,j) = 1 − (r − 1) / K      j at position r in i's list x, else 0
 *
 * also_viewed(i) = the gated co-view list (W2); stored only with at least 4 items
 * goes_with(i)   = merchant "goes with" picks, then gated co_buy, then gated co_cart (W3, W12),
 *                  with every alternative the merchant did not pick dropped (§4.5)
 * ```
 *
 * A co-viewed item with no catalog resemblance at all (the phone's charger) is a complement, not a
 * similar item, so W1's behavioural candidates need some content similarity. Each product moves from
 * content to behaviour on its own schedule: a new product starts content-only, a busy one leans on
 * what people did.
 */

/** `product_neighbors.kind`: one row per product and list (codes are permanent). */
export const NEIGHBOR_KIND = { similar: 1, also_viewed: 2, goes_with: 3 } as const;
export type NeighborKind = keyof typeof NEIGHBOR_KIND;
export const NEIGHBOR_KINDS = Object.keys(NEIGHBOR_KIND) as NeighborKind[];

/** `product_neighbors.sources[]`: where each neighbour came from (codes are permanent). */
export const NEIGHBOR_SOURCE = { picked: 1, co_view: 2, co_cart: 3, co_buy: 4, content: 5 } as const;
export type NeighborSource = keyof typeof NEIGHBOR_SOURCE;

/** The blend constant k of w_i = s_i / (s_i + k). */
export const BLEND_K = 20;
/** Stored neighbours per product and kind. */
export const LIST_SIZE = 30;
/** W2 shows only with this many gated neighbours (§4.1's item-list gate). */
export const MIN_ALSO_VIEWED = 4;
/** The hysteresis window: only the displayed top 12 decides whether a list is rewritten (§6.4). */
export const DISPLAYED_TOP = 12;
/** ... and it is rewritten when at least this many of those items changed. */
export const MIN_DISPLAYED_CHANGE = 2;

export interface ListEntry {
    id: number;
    score: number;
    source: NeighborSource;
}

export interface ProductList {
    kind: NeighborKind;
    entries: ListEntry[];
}

/** w_i = s_i / (s_i + k). */
export function blendWeight(support: number, k: number = BLEND_K): number {
    return support <= 0 ? 0 : support / (support + k);
}

/** rank_x = 1 − (r − 1) / K for a 1-based position r ≤ K, else 0. */
export function positionRank(position: number, size: number = LIST_SIZE): number {
    if (position < 1 || position > size) return 0;
    return 1 - (position - 1) / size;
}

export interface ListInput {
    productId: number;
    /** s_i (co-view support in distinct visitors). */
    support: number;
    coView: ReadonlyArray<Neighbor>;
    coCart: ReadonlyArray<Neighbor>;
    coBuy: ReadonlyArray<Neighbor>;
    content: ReadonlyArray<ContentNeighbor>;
    /** Merchant upsells ("similar picks"), in their order. */
    similarPicks: ReadonlyArray<number>;
    /** Merchant cross-sells ("goes with"), in their order. */
    goesWithPicks: ReadonlyArray<number>;
    /** Products a list may show (sellable, not merchant-excluded); picks need it too. */
    eligible: ReadonlySet<number>;
    /** attr(i, j) of the anchor with a candidate (§4.5). */
    attr: (j: number) => number;
    /** alternative(i, j) (§4.5). */
    isAlternative: (j: number) => boolean;
    /** The merchant switched automatic suggestions off for this product: picks only. */
    automaticOff?: boolean;
    /** Behavioural candidates of W1 need at least this content similarity (default 0.2). */
    minRelatedness?: number;
    k?: number;
}

function picksOf(input: ListInput, picks: ReadonlyArray<number>, seen: Set<number>): ListEntry[] {
    const entries: ListEntry[] = [];
    for (const id of picks) {
        if (id === input.productId || seen.has(id) || !input.eligible.has(id)) continue;
        seen.add(id);
        entries.push({ id, score: 1, source: "picked" });
    }
    return entries;
}

/** The three lists of one product (empty lists are left out). */
export function buildProductLists(input: ListInput): ProductList[] {
    const lists: ProductList[] = [];
    const usable = (id: number) => id !== input.productId && input.eligible.has(id);
    const minRelatedness = input.minRelatedness ?? 0.2;

    /** W1: similar. */
    {
        const seen = new Set<number>();
        const entries = picksOf(input, input.similarPicks, seen);
        if (!input.automaticOff) {
            const w = blendWeight(input.support, input.k ?? BLEND_K);
            const behaviour = input.coView.filter((n) => usable(n.id) && input.attr(n.id) >= minRelatedness);
            const content = input.content.filter((n) => usable(n.id));
            const cfRank = new Map(behaviour.map((n, index) => [n.id, positionRank(index + 1)]));
            const contentRank = new Map(content.map((n, index) => [n.id, positionRank(index + 1)]));
            const candidates = new Set([...cfRank.keys(), ...contentRank.keys()]);
            const blended: ListEntry[] = [];
            for (const id of candidates) {
                if (seen.has(id)) continue;
                const cf = w * (cfRank.get(id) ?? 0);
                const ct = (1 - w) * (contentRank.get(id) ?? 0);
                const score = cf + ct;
                if (score <= 0) continue;
                /** A gated behavioural neighbour is labelled by its evidence, however the blend weighs it. */
                blended.push({ id, score, source: cf > 0 ? "co_view" : "content" });
            }
            blended.sort((a, b) => b.score - a.score || a.id - b.id);
            entries.push(...blended);
        }
        if (entries.length > 0) lists.push({ kind: "similar", entries: entries.slice(0, LIST_SIZE) });
    }

    /** W2: also viewed (behaviour only, gated at 4). */
    if (!input.automaticOff) {
        const entries: ListEntry[] = input.coView
            .filter((n) => usable(n.id))
            .slice(0, LIST_SIZE)
            .map((n) => ({ id: n.id, score: n.score, source: "co_view" as const }));
        if (entries.length >= MIN_ALSO_VIEWED) lists.push({ kind: "also_viewed", entries });
    }

    /** W3: goes with (complements; alternatives the merchant did not pick are dropped). */
    {
        const seen = new Set<number>();
        const entries = picksOf(input, input.goesWithPicks, seen);
        if (!input.automaticOff) {
            for (const [relation, list] of [
                ["co_buy", input.coBuy],
                ["co_cart", input.coCart],
            ] as const) {
                for (const n of list) {
                    if (!usable(n.id) || seen.has(n.id) || input.isAlternative(n.id)) continue;
                    seen.add(n.id);
                    entries.push({ id: n.id, score: n.score, source: relation });
                }
            }
        }
        if (entries.length > 0) lists.push({ kind: "goes_with", entries: entries.slice(0, LIST_SIZE) });
    }

    return lists;
}

/**
 * Whether a stored list should be rewritten (§6.4's hysteresis): the merchant's picks changed, the
 * displayed top 12 changed by at least 2 items (or shows a different number of items), or the stored
 * list shows an item that is no longer eligible. Time decay reshuffles ranks a little every night; that alone writes nothing.
 */
export function listChanged(
    previous: { ids: ReadonlyArray<number>; sources: ReadonlyArray<number> } | null,
    next: ReadonlyArray<ListEntry>,
    eligible: ReadonlySet<number>,
): boolean {
    if (!previous) return next.length > 0;
    if (next.length === 0) return previous.ids.length > 0;
    const picked = NEIGHBOR_SOURCE.picked;
    const previousPicks = previous.ids.filter((_, index) => previous.sources[index] === picked);
    const nextPicks = next.filter((entry) => entry.source === "picked").map((entry) => entry.id);
    if (previousPicks.length !== nextPicks.length || previousPicks.some((id, index) => id !== nextPicks[index])) return true;
    if (previous.ids.some((id) => !eligible.has(id))) return true;
    const before = new Set(previous.ids.slice(0, DISPLAYED_TOP));
    const after = next.slice(0, DISPLAYED_TOP).map((entry) => entry.id);
    /** A short list that grew or shrank shows a different number of items: always rewritten. */
    if (before.size !== after.length) return true;
    let changed = 0;
    for (const id of after) if (!before.has(id)) changed += 1;
    return changed >= MIN_DISPLAYED_CHANGE;
}
