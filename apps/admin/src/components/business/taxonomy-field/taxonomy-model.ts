import { foldSearchText, matchScore } from "@raayti/links";

/**
 * The pure core under every taxonomy picker in the admin (`TaxonomyField`, `TaxonomyPicker`,
 * `CategoryFilter`, the category parent picker): the tree, paths, Persian-aware search and ranking,
 * free-entry tokens and the chip keyboard. No React, no I/O; `taxonomy-model.test.ts` covers it.
 */

/** A term id: numeric for catalogue taxonomies, the name itself for customer tags. */
export type TaxonomyId = number | string;

/** One term as every picker sees it, already in the shop's main language. */
export interface TaxonomyNode {
    id: TaxonomyId;
    name: string;
    /** The parent term (categories); `null` / absent for a root or a flat taxonomy. */
    parentId?: TaxonomyId | null;
    /** How many products (or customers) use it; ranks suggestions. */
    count?: number;
    /** A small image (a brand logo, a category image). */
    imageUrl?: string | null;
}

export interface TaxonomyIndex {
    nodes: readonly TaxonomyNode[];
    byId: ReadonlyMap<TaxonomyId, TaxonomyNode>;
    /** Children per parent id, `null` for the roots, in source order. */
    children: ReadonlyMap<TaxonomyId | null, readonly TaxonomyNode[]>;
    /** Some term has a parent: pickers browse it as a tree. */
    hierarchical: boolean;
}

/** One row a picker lists. */
export interface TaxonomyRow {
    node: TaxonomyNode;
    /** Tree depth while browsing; 0 for search hits and flat lists. */
    depth: number;
    /** The ancestors' names, root first («کامپیوتر», «شبکه»). */
    ancestors: string[];
    /** A search hit (the row shows its path under the name instead of indenting). */
    hit: boolean;
}

/** The separator between path segments («کامپیوتر › شبکه › مودم»). */
export const PATH_SEPARATOR = " › ";

/** The deepest a path walk goes, so a corrupt parent chain can never loop. */
const MAX_DEPTH = 16;

/**
 * Index `nodes` by id and by parent. A parent id that is not in the list (a filtered or deleted
 * parent) makes the term a root, so nothing disappears from the tree.
 */
export function buildTaxonomyIndex(nodes: readonly TaxonomyNode[]): TaxonomyIndex {
    const byId = new Map<TaxonomyId, TaxonomyNode>();
    for (const node of nodes) if (!byId.has(node.id)) byId.set(node.id, node);
    const unique = [...byId.values()];
    const children = new Map<TaxonomyId | null, TaxonomyNode[]>();
    let hierarchical = false;
    for (const node of unique) {
        const parent = node.parentId !== undefined && node.parentId !== null && byId.has(node.parentId) ? node.parentId : null;
        if (parent !== null && parent !== node.id) hierarchical = true;
        const key = parent === node.id ? null : parent;
        const bucket = children.get(key);
        if (bucket === undefined) children.set(key, [node]);
        else bucket.push(node);
    }
    return { nodes: unique, byId, children, hierarchical };
}

/** The ancestors of `id`, root first (not the term itself). Cycle-safe. */
export function ancestorsOf(index: TaxonomyIndex, id: TaxonomyId): TaxonomyNode[] {
    const out: TaxonomyNode[] = [];
    const seen = new Set<TaxonomyId>([id]);
    let parentId = index.byId.get(id)?.parentId ?? null;
    while (parentId !== null && out.length < MAX_DEPTH && !seen.has(parentId)) {
        const parent = index.byId.get(parentId);
        if (parent === undefined) break;
        seen.add(parentId);
        out.unshift(parent);
        parentId = parent.parentId ?? null;
    }
    return out;
}

/** «کامپیوتر › شبکه › مودم» for `id`; `""` for an unknown id. */
export function pathLabel(index: TaxonomyIndex, id: TaxonomyId, separator = PATH_SEPARATOR): string {
    const node = index.byId.get(id);
    if (node === undefined) return "";
    return [...ancestorsOf(index, id).map((ancestor) => ancestor.name), node.name].join(separator);
}

/** `id` and every term under it (a parent picker must not offer them). */
export function subtreeIds(index: TaxonomyIndex, id: TaxonomyId): Set<TaxonomyId> {
    const out = new Set<TaxonomyId>([id]);
    const stack: TaxonomyId[] = [id];
    while (stack.length > 0) {
        const current = stack.pop() as TaxonomyId;
        for (const child of index.children.get(current) ?? []) {
            if (out.has(child.id)) continue;
            out.add(child.id);
            stack.push(child.id);
        }
    }
    return out;
}

/** The whole tree in pre-order (parents before their children, siblings in source order). */
export function treeRows(index: TaxonomyIndex, excludeIds: ReadonlySet<TaxonomyId> = new Set()): TaxonomyRow[] {
    const out: TaxonomyRow[] = [];
    const visited = new Set<TaxonomyId>();
    const walk = (parentId: TaxonomyId | null, depth: number, ancestors: string[]) => {
        for (const node of index.children.get(parentId) ?? []) {
            if (visited.has(node.id) || excludeIds.has(node.id)) continue;
            visited.add(node.id);
            out.push({ node, depth, ancestors, hit: false });
            if (depth < MAX_DEPTH) walk(node.id, depth + 1, [...ancestors, node.name]);
        }
    };
    walk(null, 0, []);
    return out;
}

/** Most used first, then by name (Persian collation). The flat browse order for brands and tags. */
export function usageRows(index: TaxonomyIndex, excludeIds: ReadonlySet<TaxonomyId> = new Set()): TaxonomyRow[] {
    return index.nodes
        .filter((node) => !excludeIds.has(node.id))
        .toSorted((a, b) => (b.count ?? 0) - (a.count ?? 0) || a.name.localeCompare(b.name, "fa"))
        .map((node) => ({ node, depth: 0, ancestors: [], hit: false }));
}

/**
 * Rank the terms that match `query`. Folds Persian spellings (ی/ي, ک/ك, ZWNJ, digits) through
 * `@raayti/links`, scores the name first (exact > prefix > word > substring), and also matches a
 * term through its parents so «کابل لپ» finds «لوازم جانبی لپ تاپ › کابل» (a path-only match ranks
 * below a name match). Ties go to the more used term, then the shorter name.
 */
export function searchTaxonomy(
    index: TaxonomyIndex,
    query: string,
    excludeIds: ReadonlySet<TaxonomyId> = new Set(),
): TaxonomyRow[] {
    if (foldSearchText(query) === "") return [];
    const scored: { row: TaxonomyRow; score: number }[] = [];
    for (const node of index.nodes) {
        if (excludeIds.has(node.id)) continue;
        const ancestors = ancestorsOf(index, node.id).map((ancestor) => ancestor.name);
        const byName = matchScore(query, node.name);
        const byPath = ancestors.length > 0 ? matchScore(query, [...ancestors, node.name].join(" ")) * 0.6 : 0;
        const score = Math.max(byName, byPath);
        if (score <= 0) continue;
        scored.push({ row: { node, depth: 0, ancestors, hit: true }, score });
    }
    scored.sort(
        (a, b) =>
            b.score - a.score ||
            (b.row.node.count ?? 0) - (a.row.node.count ?? 0) ||
            a.row.node.name.length - b.row.node.name.length,
    );
    return scored.map((entry) => entry.row);
}

/**
 * What a picker lists for `query`: the ranked hits while searching; otherwise the tree (categories)
 * or the most used first (brands, tags).
 */
export function pickerRows(index: TaxonomyIndex, query: string, excludeIds: ReadonlySet<TaxonomyId> = new Set()): TaxonomyRow[] {
    if (foldSearchText(query) !== "") return searchTaxonomy(index, query, excludeIds);
    return index.hierarchical ? treeRows(index, excludeIds) : usageRows(index, excludeIds);
}

/** The term named exactly `name` once both are folded («ميز» is «میز»), if any. */
export function findExact(index: TaxonomyIndex, name: string): TaxonomyNode | undefined {
    const folded = foldSearchText(name);
    if (folded === "") return undefined;
    return index.nodes.find((node) => foldSearchText(node.name) === folded);
}

/** Offer «ساخت «…»» when the query is not empty and no term already has that name. */
export function canCreate(index: TaxonomyIndex, query: string): boolean {
    return foldSearchText(query) !== "" && findExact(index, query) === undefined;
}

/** Characters that end a free-entry token: the Latin and Persian comma, semicolons, new lines and tabs. */
export const TOKEN_SEPARATORS = /[,،;؛\n\t]+/;

/** Split pasted or typed text into names: trimmed, no empties, the first spelling of each folded duplicate. */
export function splitTokens(text: string): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of text.split(TOKEN_SEPARATORS)) {
        const name = raw.replace(/\s+/g, " ").trim();
        const folded = foldSearchText(name);
        if (folded === "" || seen.has(folded)) continue;
        seen.add(folded);
        out.push(name);
    }
    return out;
}

/** What to do with free-entry tokens: ids to add (existing terms, not yet chosen) and names to create. */
export function resolveTokens(
    index: TaxonomyIndex,
    tokens: readonly string[],
    selected: readonly TaxonomyId[],
): { add: TaxonomyId[]; create: string[] } {
    const add: TaxonomyId[] = [];
    const create: string[] = [];
    for (const token of tokens) {
        const existing = findExact(index, token);
        if (existing === undefined) create.push(token);
        else if (!selected.includes(existing.id) && !add.includes(existing.id)) add.push(existing.id);
    }
    return { add, create };
}

/** Toggle `id` in a multi-value selection, keeping the order of the rest. */
export function toggleId(selected: readonly TaxonomyId[], id: TaxonomyId): TaxonomyId[] {
    return selected.includes(id) ? selected.filter((existing) => existing !== id) : [...selected, id];
}

/** A key pressed on a chip, mapped to what the chip row should do. */
export type ChipKeyAction =
    | { type: "none" }
    | { type: "focus"; index: number }
    | { type: "remove"; index: number; focus: number };

/**
 * The chip row's keyboard: the arrows walk the chips in reading order (← is "next" under RTL),
 * Home / End jump, Backspace / Delete remove the focused chip and move focus to the one that takes
 * its place (the previous one for Backspace on the last chip). `focus === count - 1` after a removal
 * means "the add button" when the caller renders it after the chips.
 */
export function chipKeyAction(key: string, index: number, count: number, dir: "ltr" | "rtl"): ChipKeyAction {
    if (count <= 0 || index < 0 || index >= count) return { type: "none" };
    const next = dir === "rtl" ? "ArrowLeft" : "ArrowRight";
    const previous = dir === "rtl" ? "ArrowRight" : "ArrowLeft";
    if (key === next) return index < count - 1 ? { type: "focus", index: index + 1 } : { type: "none" };
    if (key === previous) return index > 0 ? { type: "focus", index: index - 1 } : { type: "none" };
    if (key === "Home") return { type: "focus", index: 0 };
    if (key === "End") return { type: "focus", index: count - 1 };
    if (key === "Backspace") return { type: "remove", index, focus: Math.max(0, index - 1) };
    if (key === "Delete") return { type: "remove", index, focus: index };
    return { type: "none" };
}
