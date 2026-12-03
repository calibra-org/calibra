import "server-only";
import { type Category, getCategories } from "#/lib/data";
import { routes } from "#/lib/routes";

/** A category page's resolved category, its ancestors (root first, itself last) and its direct children. */
export interface CategoryModel {
    category: Category;
    trail: Category[];
    children: Category[];
    /** Children, then grandchildren and so on (breadth first, menu order), at most 16: landing tiles. */
    descendants: Category[];
    all: Category[];
}

/** How many descendants a landing page tiles at most. */
const MAX_DESCENDANTS = 16;

/** The category page path for a category: its localized slug, else its id (which redirects). */
export function categoryPath(category: Pick<Category, "id" | "slug">): string {
    return routes.category.generate({ slug: category.slug ?? String(category.id) });
}

/**
 * Resolve a `/category/[slug]` reference: the localized slug, or (after a language switch through
 * the locale-neutral `/category/{id}` path) the numeric id. `null` when no such category exists.
 * Callers redirect when `ref` is not the category's canonical slug.
 */
export async function loadCategory(ref: string): Promise<CategoryModel | null> {
    const all = await getCategories();
    const decoded = decodeURIComponent(ref);
    const category =
        all.find((c) => c.slug === decoded) ?? (/^\d+$/.test(decoded) ? all.find((c) => c.id === Number(decoded)) : undefined);
    if (!category) return null;
    const trail: Category[] = [];
    const seen = new Set<number>();
    let cursor: Category | undefined = category;
    while (cursor && !seen.has(cursor.id)) {
        seen.add(cursor.id);
        trail.unshift(cursor);
        const parentId: number | null | undefined = cursor.parent_id;
        cursor = parentId ? all.find((c) => c.id === parentId) : undefined;
    }
    const childrenOf = (id: number) =>
        all
            .filter((c) => c.parent_id === id && c.id !== id && (c.name ?? "").trim() !== "")
            .sort((a, b) => a.menu_order - b.menu_order || (a.name ?? "").localeCompare(b.name ?? ""));
    const children = childrenOf(category.id);
    const descendants: Category[] = [];
    const queue = [...children];
    const visited = new Set<number>([category.id]);
    while (queue.length > 0 && descendants.length < MAX_DESCENDANTS) {
        const next = queue.shift()!;
        if (visited.has(next.id)) continue;
        visited.add(next.id);
        descendants.push(next);
        queue.push(...childrenOf(next.id));
    }
    return { category, trail, children, descendants, all };
}
