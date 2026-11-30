import { Icon, LayoutGrid } from "lucide-react";

import { cn } from "#/templates/bazaar/lib/cn";

import type { CategoryNode } from "../lib/category-tree";

/**
 * The one category glyph of the bazaar template (mega menu, category browser and sheet,
 * `/categories`, search rows, landing tiles). It draws `node.icon` — the merchant's pick, else a
 * name-based default (`categoryIcon()`) — from `node.iconNode`, the SVG geometry the server
 * resolved for it (`withCategoryIconNodes()`); without geometry it falls back to the generic grid.
 *
 * Bundle and paint: no icon catalogue reaches the browser. The geometry is part of the tree props,
 * so the icon is in the server HTML at its final size (no flash, no layout shift), and the client
 * ships only lucide's `Icon` renderer plus the one static fallback glyph. Lazy `DynamicIcon` was
 * rejected: it renders nothing until each icon's chunk arrives, on every menu open.
 *
 * Decorative (`aria-hidden`): the category name always sits next to it. Size and colour come from
 * `className` (`size-5 text-muted-foreground`, …); `strokeWidth` defaults to lucide's 2.
 */
export function CategoryIcon({
    node,
    className,
    strokeWidth,
}: {
    node: Pick<CategoryNode, "icon" | "iconNode">;
    className?: string;
    strokeWidth?: number;
}) {
    if (node.iconNode && node.iconNode.length > 0) {
        return (
            <Icon
                iconNode={node.iconNode}
                aria-hidden="true"
                strokeWidth={strokeWidth}
                className={cn("shrink-0", className)}
                data-icon={node.icon ?? undefined}
            />
        );
    }
    return <LayoutGrid aria-hidden="true" strokeWidth={strokeWidth} className={cn("shrink-0", className)} />;
}
