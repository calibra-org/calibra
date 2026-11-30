import "server-only";
import dynamicIconImports from "lucide-react/dynamicIconImports";

import type { CategoryIconNode, CategoryNode } from "./category-tree";

/**
 * Server-side resolution of category icons to their SVG geometry.
 *
 * Why on the server: a category's icon is data (any of ~2,000 lucide names the merchant picked in
 * the admin), so it cannot be a static import, and the client alternative (`DynamicIcon`) renders
 * nothing until each icon's chunk arrives — an empty slot that pops in on every menu open, plus the
 * ~2,400-entry lazy-import map in the client bundle. Resolving here instead costs the browser
 * nothing: only the few icons the tree actually uses are loaded (each lucide icon is its own module
 * behind `dynamicIconImports`, so the server never parses the rest), and their geometry (a few
 * hundred bytes each) rides along in the tree props. `CategoryIcon` then renders it synchronously
 * with lucide's tiny `Icon` renderer — present in the server HTML, so no flash and no layout shift.
 */

type IconModule = { __iconData?: { node?: CategoryIconNode } };

const loaders = dynamicIconImports as unknown as Record<string, (() => Promise<IconModule>) | undefined>;

/** Process-wide memo: an icon's geometry never changes within a deployed lucide version. */
const memo = new Map<string, Promise<CategoryIconNode | null>>();

/** One icon's geometry, or `null` for an unknown name or a failed load (the caller shows the generic glyph). */
export function loadIconNode(name: string): Promise<CategoryIconNode | null> {
    const cached = memo.get(name);
    if (cached) return cached;
    const loader = Object.hasOwn(loaders, name) ? loaders[name] : undefined;
    const pending = loader
        ? loader()
              .then((module) => module.__iconData?.node ?? null)
              .catch(() => null)
        : Promise.resolve(null);
    memo.set(name, pending);
    return pending;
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
