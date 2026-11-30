import type { CategoryNode } from "./category-tree";

/**
 * How the desktop mega menu lays out one root category's panel (pure, unit-tested). The panel
 * picks the layout from the shape of the root's subtree instead of forcing one grid on every shop:
 *
 * - `products` — a root without sub-categories: its best sellers, never an empty pane.
 * - `tiles` — (almost) every sub-category is a leaf: a grid of category tiles, with the root's
 *   best sellers alongside. A column of headings with nothing under them reads as a broken list;
 *   the rare sub-category that does have children is still one click away on its tile's page.
 * - `columns` — the reference layout: level-2 headings with their level-3 links flowing in
 *   masonry columns. Long lists are capped with a "N more" link to the heading's page. Few rows
 *   leave room for the best-seller aside; a dense root uses the whole width.
 */

/** Level-3 links shown under one heading before the rest fold into "N more". */
export const LEAF_CAP = 8;

/** Below this share of sub-categories that have children of their own, the panel shows tiles. */
export const TILES_BELOW = 0.25;

/** Rows one masonry column holds comfortably in the panel before another column is worth it. */
export const ROWS_PER_COLUMN = 11;

/** Most masonry columns the panel fits beside the root rail. */
export const MAX_COLUMNS = 4;

/** Above this many rows the best-seller aside would crowd the columns, so it is left out. */
export const ASIDE_MAX_ROWS = 2 * ROWS_PER_COLUMN;

export interface MenuSection {
    node: CategoryNode;
    /** The level-3 links shown (at most `LEAF_CAP`). */
    links: CategoryNode[];
    /** How many more level-3 categories the heading's page holds. */
    hidden: number;
}

export type MenuLayout =
    | { kind: "products" }
    | { kind: "tiles"; tiles: CategoryNode[] }
    | { kind: "columns"; sections: MenuSection[]; columns: 1 | 2 | 3 | 4; aside: boolean };

/** The panel layout for `root` (see the module doc). */
export function menuLayout(root: CategoryNode, cap = LEAF_CAP): MenuLayout {
    if (root.children.length === 0) return { kind: "products" };
    const branching = root.children.filter((child) => child.children.length > 0).length;
    if (branching / root.children.length < TILES_BELOW) return { kind: "tiles", tiles: root.children };

    const sections = root.children.map((node) => {
        /** One hidden link is not worth a "1 more" row: it takes the same space, so show it. */
        const shown = node.children.length <= cap + 1 ? node.children.length : cap;
        return { node, links: node.children.slice(0, shown), hidden: node.children.length - shown };
    });
    const rows = sections.reduce((sum, s) => sum + 1 + s.links.length + (s.hidden > 0 ? 1 : 0), 0);
    const aside = rows <= ASIDE_MAX_ROWS;
    const room = aside ? MAX_COLUMNS - 1 : MAX_COLUMNS;
    const wanted = Math.ceil(rows / ROWS_PER_COLUMN);
    const columns = Math.max(1, Math.min(room, sections.length, Math.max(2, wanted))) as 1 | 2 | 3 | 4;
    return { kind: "columns", sections, columns, aside };
}

/** A path compared loosely: decoded (slugs are percent-encoded in hrefs) and without a trailing slash. */
function normalizePath(path: string): string {
    let decoded = path;
    try {
        decoded = decodeURIComponent(path);
    } catch {
        /** A malformed escape stays as it is. */
    }
    return decoded.length > 1 ? decoded.replace(/\/+$/, "") : decoded;
}

/**
 * The root whose subtree holds the category at `pathname` (the shopper is browsing it), or `null`.
 * The menu opens on that root, so "where am I" is the first thing it shows.
 */
export function rootForPath(tree: readonly CategoryNode[], pathname: string): CategoryNode | null {
    const target = normalizePath(pathname);
    const contains = (node: CategoryNode): boolean =>
        normalizePath(node.href) === target || node.children.some((child) => contains(child));
    return tree.find((root) => contains(root)) ?? null;
}

/** Whether `href` is the page at `pathname` (loose comparison, see `rootForPath`). */
export function isCurrentPath(href: string, pathname: string): boolean {
    return normalizePath(href) === normalizePath(pathname);
}
