import "server-only";
import { loadLucideIconCatalogue } from "@raayti/shared/lucide-icons";
import { cacheLife } from "next/cache";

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
 *
 * The lookup runs inside `'use cache'`: the catalogue is a lazy `import()`, and under `next dev`
 * compiling a lazy chunk records its timing (`Date.now()`) in the async context of whoever imported
 * it. Outside a cache scope that is the page shell's render, which Next reports as a blocking route
 * ("encountered the unstable value `Date.now()`", blamed on the segment's `loading.tsx`); inside
 * one it is the cache fill. Geometry never changes within a deployment, so the entry lives as long
 * as the cache allows.
 */

/** The geometry of each known name (unknown names are left out). A failed load throws, so it is never cached. */
async function iconNodes(names: readonly string[]): Promise<Record<string, CategoryIconNode>> {
    "use cache";
    cacheLife("max");
    const catalogue = await loadLucideIconCatalogue();
    const nodes: Record<string, CategoryIconNode> = {};
    for (const name of names) {
        const node = catalogue.get(name) as CategoryIconNode | undefined;
        if (node) nodes[name] = node;
    }
    return nodes;
}

/** Each name's geometry; empty when the catalogue failed to load (every node shows the generic glyph). */
async function resolveIconNodes(names: ReadonlySet<string>): Promise<Record<string, CategoryIconNode>> {
    if (names.size === 0) return {};
    try {
        return await iconNodes([...names].sort());
    } catch {
        return {};
    }
}

/** The tree with every node's `icon` resolved to `iconNode` (`null` for an unknown name or a failed load). */
export async function withCategoryIconNodes(tree: readonly CategoryNode[]): Promise<CategoryNode[]> {
    const names = new Set<string>();
    const collect = (nodes: readonly CategoryNode[]) => {
        for (const node of nodes) {
            if (node.icon) names.add(node.icon);
            collect(node.children);
        }
    };
    collect(tree);
    const resolved = await resolveIconNodes(names);
    const attach = (node: CategoryNode): CategoryNode => ({
        ...node,
        iconNode: node.icon ? (resolved[node.icon] ?? null) : null,
        children: node.children.map(attach),
    });
    return tree.map(attach);
}
