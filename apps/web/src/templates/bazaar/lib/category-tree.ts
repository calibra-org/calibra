import { defaultCategoryIcon } from "@calibra/shared/category-icons";
import type { LucideIconNode } from "lucide-react";

import { taxonomyImageSrc } from "#/lib/product-image";

/**
 * The shop's category tree, built once on the server from the flat `GET /categories` list (linked
 * by `parent_id`) and passed to the mega menu, the category browser and the search panel as plain
 * serializable props. Pure.
 */

/** The flat category fields the tree needs (a full `Category` satisfies it). */
export interface FlatCategory {
    id: number;
    parent_id?: number | null;
    name?: string | null;
    slug?: string | null;
    menu_order: number;
    /** Thumbnail URL; `null`/absent → an icon tile. */
    image_url?: string | null;
    /** Full-size original, preferred so `next/image` resizes from a sharp source. */
    image?: { url: string } | null;
    /** The merchant-picked lucide icon (kebab-case), `null`/absent when none was picked. */
    icon?: string | null;
}

/** A lucide icon's SVG geometry, resolved on the server (`withCategoryIconNodes`). */
export type CategoryIconNode = LucideIconNode[];

/** One node of the menu tree: only what menus render. */
export interface CategoryNode {
    id: number;
    name: string;
    /** The category page path (`/category/<slug>`, or the id, which redirects). */
    href: string;
    image: string | null;
    /** The lucide icon to show: the merchant's pick, else a name-based default; `null` → the generic glyph. */
    icon: string | null;
    /**
     * `icon`'s SVG geometry, attached on the server by `withCategoryIconNodes()` so `CategoryIcon`
     * renders it synchronously (no client icon catalogue, no flash). Absent → the generic glyph.
     */
    iconNode?: CategoryIconNode | null;
    children: CategoryNode[];
}

/** The image a category carries, when the API sends one. */
export function categoryImage(category: Pick<FlatCategory, "image_url" | "image">): string | null {
    return taxonomyImageSrc(category);
}

/** The icon a category shows: the merchant's pick, else the default for its name, else `null`. */
export function categoryIcon(category: Pick<FlatCategory, "icon" | "name">): string | null {
    const picked = typeof category.icon === "string" ? category.icon.trim() : "";
    return picked !== "" ? picked : defaultCategoryIcon(category.name);
}

/** A category page path: the localized slug, else the id. */
export function categoryHref(category: Pick<FlatCategory, "id" | "slug">): string {
    return `/category/${category.slug ? encodeURIComponent(category.slug) : category.id}`;
}

/**
 * Build the tree: roots first, children in menu order (then name), nameless categories dropped
 * (they cannot be labelled), and cycles / orphans guarded — a category whose parent is missing
 * becomes a root rather than disappearing, and a cycle is cut where it closes. `maxDepth` limits
 * nesting (menus show three levels).
 */
export function buildCategoryTree(categories: readonly FlatCategory[], maxDepth = 3): CategoryNode[] {
    const named = categories.filter((c) => (c.name ?? "").trim() !== "");
    const byId = new Map(named.map((c) => [c.id, c]));
    const childrenOf = new Map<number | null, FlatCategory[]>();
    for (const category of named) {
        const parentId = category.parent_id ?? null;
        const parent = parentId !== null && byId.has(parentId) && parentId !== category.id ? parentId : null;
        const list = childrenOf.get(parent) ?? [];
        list.push(category);
        childrenOf.set(parent, list);
    }
    const order = (a: FlatCategory, b: FlatCategory) => a.menu_order - b.menu_order || (a.name ?? "").localeCompare(b.name ?? "");
    const build = (parent: number | null, depth: number, seen: Set<number>): CategoryNode[] => {
        if (depth > maxDepth) return [];
        return (childrenOf.get(parent) ?? [])
            .filter((c) => !seen.has(c.id))
            .sort(order)
            .map((c) => {
                const nextSeen = new Set(seen).add(c.id);
                return {
                    id: c.id,
                    name: c.name!.trim(),
                    href: categoryHref(c),
                    image: categoryImage(c),
                    icon: categoryIcon(c),
                    children: build(c.id, depth + 1, nextSeen),
                };
            });
    };
    return build(null, 1, new Set());
}

/** The path from a root to the category with `id` (inclusive), or `[]` when it is not in the tree. */
export function categoryPath(tree: readonly CategoryNode[], id: number): CategoryNode[] {
    for (const node of tree) {
        if (node.id === id) return [node];
        const below = categoryPath(node.children, id);
        if (below.length > 0) return [node, ...below];
    }
    return [];
}

/**
 * Categories whose name contains `query` (case-insensitive, Persian/Arabic letter variants folded),
 * shallowest first, at most `limit` — the "‹q› in ‹category›" rows of the search panel.
 */
export function matchCategories(tree: readonly CategoryNode[], query: string, limit = 4): CategoryNode[] {
    const needle = foldText(query);
    if (needle.length < 2) return [];
    const out: CategoryNode[] = [];
    const queue: CategoryNode[] = [...tree];
    while (queue.length > 0 && out.length < limit) {
        const node = queue.shift()!;
        if (foldText(node.name).includes(needle)) out.push(node);
        queue.push(...node.children);
    }
    return out;
}

/** Lower-case, trim, and fold the Arabic yeh/kaf to Persian so "كتاب" matches "کتاب". */
export function foldText(text: string): string {
    return text.trim().toLocaleLowerCase().replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/\s+/g, " ");
}
