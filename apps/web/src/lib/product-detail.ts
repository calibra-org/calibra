/**
 * Pure helpers for the product page, kept out of the component so they are unit-testable.
 */

interface CategoryRef {
    id: number;
    name?: string | null;
    slug?: string | null;
}

interface CategoryNode {
    id: number;
    parent_id?: number | null;
}

/**
 * The most specific of a product's categories: one that is not an ancestor of another linked
 * category. A product linked to "Phones" and "Phones › Android" gets "Android", so the breadcrumb
 * shows the full trail whatever order the API returns the links in. Falls back to the first link.
 */
export function deepestCategory<T extends CategoryRef>(linked: T[], tree: CategoryNode[]): T | undefined {
    if (linked.length <= 1) return linked[0];
    const parentOf = new Map(tree.map((node) => [node.id, node.parent_id ?? null]));
    const ancestors = new Set<number>();
    for (const category of linked) {
        const seen = new Set<number>();
        for (
            let parent = parentOf.get(category.id) ?? null;
            parent !== null && !seen.has(parent);
            parent = parentOf.get(parent) ?? null
        ) {
            seen.add(parent);
            ancestors.add(parent);
        }
    }
    const leaves = linked.filter((category) => !ancestors.has(category.id));
    const depth = (id: number) => {
        let d = 0;
        for (let parent = parentOf.get(id) ?? null; parent !== null && d < 50; parent = parentOf.get(parent) ?? null) d += 1;
        return d;
    };
    return [...leaves].sort((a, b) => depth(b.id) - depth(a.id))[0] ?? linked[0];
}

export interface SpecRow {
    label: string;
    value: string;
    /** Specification group; rows without one are collected under `fallbackTitle` (or untitled). */
    group?: string | null;
}

/**
 * Group spec rows by their `group`, keeping first-appearance order. Ungrouped rows form one block:
 * untitled when nothing else is grouped (the classic flat table), otherwise titled `fallbackTitle`
 * and placed last.
 */
export function groupSpecRows(rows: SpecRow[], fallbackTitle: string): Array<{ title: string | null; rows: SpecRow[] }> {
    const groups = new Map<string, SpecRow[]>();
    const ungrouped: SpecRow[] = [];
    for (const row of rows) {
        if (!row.group) {
            ungrouped.push(row);
            continue;
        }
        if (!groups.has(row.group)) groups.set(row.group, []);
        groups.get(row.group)!.push(row);
    }
    const out: Array<{ title: string | null; rows: SpecRow[] }> = [...groups].map(([title, list]) => ({ title, rows: list }));
    if (ungrouped.length > 0) out.push({ title: out.length > 0 ? fallbackTitle : null, rows: ungrouped });
    return out;
}

/** The review fields the summary and sorting read (matches `Review`). */
export interface ReviewLike {
    rating: number;
    created_at?: string | null;
    pros?: string[] | null;
    cons?: string[] | null;
    likes_count?: number | null;
}

export interface ReviewStats {
    count: number;
    /** Mean rating rounded to one decimal, `null` without reviews. */
    average: number | null;
    /** Reviews per star: index 0 = 5 stars … index 4 = 1 star. */
    distribution: [number, number, number, number, number];
    /** How many reviews list pros or cons. */
    withProsCons: number;
}

/** Rating summary for a list of approved reviews (ratings outside 1–5 are clamped). Pure. */
export function reviewStats(reviews: readonly ReviewLike[]): ReviewStats {
    const distribution: [number, number, number, number, number] = [0, 0, 0, 0, 0];
    let sum = 0;
    let withProsCons = 0;
    for (const review of reviews) {
        const stars = Math.min(5, Math.max(1, Math.round(review.rating)));
        distribution[5 - stars] += 1;
        sum += stars;
        if ((review.pros?.length ?? 0) > 0 || (review.cons?.length ?? 0) > 0) withProsCons += 1;
    }
    const count = reviews.length;
    return { count, average: count > 0 ? Math.round((sum / count) * 10) / 10 : null, distribution, withProsCons };
}

export type ReviewSort = "newest" | "helpful" | "highest" | "lowest";

/**
 * Sort reviews client-side (the API has no sort yet): newest first, most liked, or by rating with
 * the newest breaking ties. Returns a new array; the input keeps its order.
 */
export function sortReviews<T extends ReviewLike>(reviews: readonly T[], sort: ReviewSort): T[] {
    const time = (review: T) => Date.parse(review.created_at ?? "") || 0;
    const byNewest = (a: T, b: T) => time(b) - time(a);
    const list = [...reviews];
    if (sort === "newest") return list.sort(byNewest);
    if (sort === "helpful") return list.sort((a, b) => (b.likes_count ?? 0) - (a.likes_count ?? 0) || byNewest(a, b));
    if (sort === "highest") return list.sort((a, b) => b.rating - a.rating || byNewest(a, b));
    return list.sort((a, b) => a.rating - b.rating || byNewest(a, b));
}
