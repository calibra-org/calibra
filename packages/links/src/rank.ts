import { searchAlternates } from "./aliases";
import type { LinkKind, LinkValue } from "./model";
import { type LinkGroup, LINK_GROUPS, LINK_KINDS } from "./registry";
import { foldSearchText, searchTokens } from "./text";

/**
 * One thing a link can point at, as the picker lists it and the chip shows it. The API's search and
 * batch resolve both answer with these.
 */
export interface LinkTarget {
    /** {@link linkKey} of `link`. */
    key: string;
    kind: LinkKind;
    /** The link to store when this target is picked. */
    link: LinkValue;
    /** Its name in the request locale. */
    label: string;
    /** A second line: the parent category, a product's category, a page's path. */
    secondary: string | null;
    /** A locale-less preview of where it opens (`/category/phones`), when it resolves. */
    path: string | null;
    /** A small image URL (products, brands, categories, collections that have one). */
    thumbnail: string | null;
    /** `false` for drafts, private collections and trashed products (picking it warns). */
    published: boolean;
    /** A category with sub-categories (the tree browser drills into it). */
    has_children?: boolean;
}

/** How a target matched the query; higher is better. 0 = no match. */
export function matchScore(query: string, text: string): number {
    const tokens = searchTokens(query);
    if (tokens.length === 0) return 0;
    const folded = foldSearchText(text);
    if (!folded) return 0;
    const whole = tokens.join(" ");
    if (folded === whole) return 100;
    if (folded.startsWith(whole)) return 85 - Math.min(10, (folded.length - whole.length) / 4);
    const words = folded.split(" ");
    const squashed = folded.replace(/ /g, "");
    let score = 0;
    for (const token of tokens) {
        const best = Math.max(...searchAlternates(token).map((spelling) => wordScore(spelling, words, folded, squashed)));
        if (best === 0) return 0;
        score += best;
    }
    const lead = searchAlternates(tokens[0]!).some((spelling) => words[0]?.startsWith(spelling));
    return Math.min(80, score / tokens.length + (lead ? 8 : 0));
}

/** How one spelling of a query word sits in the folded text: a whole word, a word prefix, inside. */
function wordScore(spelling: string, words: readonly string[], folded: string, squashed: string): number {
    if (words.some((word) => word === spelling)) return 30;
    if (words.some((word) => word.startsWith(spelling))) return 22;
    if (folded.includes(spelling) || squashed.includes(spelling.replace(/ /g, ""))) return 12;
    return 0;
}

/**
 * Kind tie-breakers: a merchant typing "گوشی" most likely wants the phones category, then a
 * collection or brand by that name, before one of hundreds of products.
 */
export const KIND_WEIGHT: Partial<Record<LinkKind, number>> = {
    category: 8,
    collection: 6,
    brand: 6,
    page: 5,
    deals: 5,
    tag: 3,
    post_category: 2,
    post: -1,
    product: 0,
};

/**
 * Ranks mixed targets for `query`: best label match (secondary text counts for a little), then the
 * kind weight, unpublished targets after published ones, shorter names first, then the original
 * order. Targets that do not match at all are dropped, unless `keepUnmatched`: the API passes it
 * for candidates its own query already matched in another language (a brand labelled «سامسونگ»
 * found by "samsung" through its English name), which then rank after every label match. Stable
 * and pure.
 */
export function rankTargets<T extends LinkTarget>(
    query: string,
    targets: readonly T[],
    options: { keepUnmatched?: boolean } = {},
): T[] {
    const floor = options.keepUnmatched ? 1 : 0;
    const scored = targets
        .map((target, index) => {
            const label = matchScore(query, target.label);
            const secondary = target.secondary ? matchScore(query, target.secondary) * 0.35 : 0;
            const base = Math.max(label, secondary, floor);
            const score = base + (KIND_WEIGHT[target.kind] ?? 2) - (target.published ? 0 : 15);
            return { target, index, base, score };
        })
        .filter((entry) => entry.base > 0);
    scored.sort((a, b) => b.score - a.score || a.target.label.length - b.target.label.length || a.index - b.index);
    return scored.map((entry) => entry.target);
}

/** One picker group: the kind filter it belongs to and its targets in rank order. */
export interface TargetGroup<T extends LinkTarget = LinkTarget> {
    group: LinkGroup;
    targets: T[];
}

/**
 * Groups ranked targets by picker filter. Groups come in the order of their best target (so the
 * group holding the top hit is first), each capped at `perGroup`.
 */
export function groupTargets<T extends LinkTarget>(ranked: readonly T[], perGroup = 6): TargetGroup<T>[] {
    const groups = new Map<LinkGroup, T[]>();
    for (const target of ranked) {
        const group = LINK_KINDS[target.kind].group;
        const list = groups.get(group) ?? [];
        if (list.length < perGroup) list.push(target);
        groups.set(group, list);
    }
    return [...groups.entries()].map(([group, targets]) => ({ group, targets }));
}

/** Groups in the fixed filter order (for suggestions, where nothing was ranked). */
export function groupInFilterOrder<T extends LinkTarget>(targets: readonly T[]): TargetGroup<T>[] {
    return LINK_GROUPS.map((group) => ({
        group,
        targets: targets.filter((target) => LINK_KINDS[target.kind].group === group),
    })).filter((entry) => entry.targets.length > 0);
}
