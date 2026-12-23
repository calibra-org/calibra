import "server-only";
import { cache } from "react";

import { type CategoryModel, categoryPath, loadCategory } from "#/lib/page-models/category";
import { htmlToText } from "#/lib/sanitize-html";

import { withCategoryIconNodes } from "../lib/category-icon-nodes";
import { type CategoryNode, categoryHref, categoryIcon, categoryImage } from "../lib/category-tree";
import { getBazaarShell } from "../shell/load-shell";
import type { CategoryViewData } from "../views/category";

/**
 * A category page's frame data (name, breadcrumbs, sub-category tiles) from the shop's cached
 * category tree, or `null` for an unknown reference. Memoized per request: the page and its skeleton
 * read the same one, so the skeleton knows whether it stands for a landing or a product grid.
 */
export const loadCategoryView = cache(async (slug: string): Promise<CategoryViewData | null> => {
    const [model, shell] = await Promise.all([loadCategory(slug), getBazaarShell()]);
    if (!model) return null;
    const { category, trail, children, descendants } = model;
    const toNode = (c: CategoryModel["category"]): CategoryNode => ({
        id: c.id,
        name: (c.name ?? "").trim(),
        href: categoryHref(c),
        image: categoryImage(c),
        icon: categoryIcon(c),
        children: [],
    });
    const [tiles, [node]] = await Promise.all([
        withCategoryIconNodes(descendants.map(toNode)),
        withCategoryIconNodes([{ ...toNode(category), children: children.map(toNode) }]),
    ]);
    return {
        node: node!,
        tiles,
        crumbs: trail.map((c, index) =>
            index === trail.length - 1 ? { label: c.name ?? "" } : { label: c.name ?? "", href: categoryHref(c) },
        ),
        pathname: categoryPath(category),
        id: category.id,
        roots: shell.tree,
        description: htmlToText(category.description).trim() || null,
    };
});
