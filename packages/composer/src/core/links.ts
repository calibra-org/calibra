import { MAX_HREF_LENGTH, normalizeHref } from "@calibra/links";

/**
 * Links are structured values from `@calibra/links` (a category, a product, a page, an external
 * address…) that the storefront resolves to a localized URL when it renders. The raw href rule
 * lives there too; these names stay for the API's legacy banner code and older imports.
 */

/** The longest raw href a link may carry. */
export const MAX_LINK_LENGTH = MAX_HREF_LENGTH;

/**
 * A raw merchant href: an internal shop path or an absolute `http(s)` URL (`javascript:`, `data:`,
 * `//host` and friends refused). Returns the canonical href, or `null`.
 */
export function normalizeLink(raw: string): string | null {
    return normalizeHref(raw);
}
