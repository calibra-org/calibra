import "server-only";
import { loadLucideIconCatalogue } from "@raayti/shared/lucide-icons";

import type { CategoryIconNode, CategoryNode } from "./category-tree";

/**
 * Server-side resolution of category icons to their SVG geometry.
 *
 * Why on the server: a category's icon is data (any of ~2,000 lucide names the merchant picked in
 * the admin), so it cannot be a static import, and the client alternative (`DynamicIcon`) renders
 * nothing until each icon's chunk arrives — an empty slot that pops in on every menu open, plus the
 * ~2,400-entry lazy-import map in the client bundle. Resolving here instead costs the browser
 * nothing: the geometry of the few icons the tree uses (a few hundred bytes each) rides along in
 * the tree props, and `CategoryIcon` renders it synchronously with lucide's tiny `Icon` renderer —
 * present in the server HTML, so no flash and no layout shift.
 *
 * The geometry comes from `@raayti/shared/lucide-icons`: the whole catalogue as ONE module, parsed
 * once per server process. `lucide-react/dynamicIconImports` (one `import()` per icon) was dropped
 * because Turbopack builds and tracks a separate server chunk for each of its ~1,600 entries.
 */

/** One icon's geometry, or `null` for an unknown name or a failed load (the caller shows the generic glyph). */
export async function loadIconNode(name: string): Promise<CategoryIconNode | null> {
    try {
        const catalogue = await loadLucideIconCatalogue();
        return (catalogue.get(name) as CategoryIconNode | undefined) ?? null;
    } catch {
        return null;
    }
}

/** The tree with every node's `icon` resolved to `iconNode`, loading each distinct icon once. */
export async function withCategoryIconNodes(tree: readonly CategoryNode[]): Promise<CategoryNode[]> {
    const names = new Set<string>();
    const collect = (nodes: readonly CategoryNode[]) => {
        for (const node of nodes) {
            if (node.icon) names.add(node.icon);
            collect(node.children);
        }
    };
    collect(tree);
    const resolved = new Map(await Promise.all([...names].map(async (name) => [name, await loadIconNode(name)] as const)));
    const attach = (node: CategoryNode): CategoryNode => ({
        ...node,
        iconNode: node.icon ? (resolved.get(node.icon) ?? null) : null,
        children: node.children.map(attach),
    });
    return tree.map(attach);
}
