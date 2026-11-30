import {
    defaultCategoryIcon,
    foldCategoryText,
    iconsMatchingKeyword,
    suggestCategoryIcons,
} from "@calibra/shared/category-icons";

/** Icons the grid shows at once; a narrower search reveals the rest. */
export const ICON_GRID_LIMIT = 120;

/**
 * The picker's search over the lucide name list. Order: icons whose fa/en commerce keywords match
 * (so «گوشی» finds `smartphone`), then names starting with the query, then names containing it.
 * The query is matched with spaces and hyphens treated alike ("gamepad 2" → `gamepad-2`). An
 * empty query lists the whole catalogue in its own (alphabetical) order.
 */
export function searchIcons(names: readonly string[], query: string): string[] {
    const folded = foldCategoryText(query).replace(/ /g, "-");
    if (folded === "") return [...names];
    const known = new Set(names);
    const out = new Set<string>(iconsMatchingKeyword(query).filter((name) => known.has(name)));
    for (const name of names) if (name.startsWith(folded)) out.add(name);
    for (const name of names) if (name.includes(folded)) out.add(name);
    return [...out];
}

/**
 * The "suggested" row: icons derived from the category name (best first), then the current pick
 * so it stays one click away. Only names in the catalogue; empty when the name gives nothing.
 */
export function suggestedIcons(names: readonly string[], categoryName: string, current: string | null): string[] {
    const known = new Set(names);
    const out = suggestCategoryIcons(categoryName, 8).filter((name) => known.has(name));
    if (current !== null && known.has(current) && !out.includes(current)) out.push(current);
    return out;
}

/** What the storefront shows for a category without a pick — the picker's "automatic" preview. */
export function automaticIcon(categoryName: string): string | null {
    return defaultCategoryIcon(categoryName);
}
