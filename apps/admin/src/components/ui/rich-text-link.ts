/**
 * URL schemes the description sanitizer keeps on `<a href>`. Mirrors `ALLOWED_URI_REGEXP` in the
 * rich-text editor's DOMPurify options so the link field never accepts a link the sanitizer would
 * silently strip on save.
 */
export const ALLOWED_LINK_HREF = /^(?:https?:\/\/|mailto:|tel:|\/)/i;

const BARE_HOST = /^[^\s/:]+\.[^\s/:]{2,}(?:[/?#]\S*)?$/;

/** Outcome of normalising what the operator typed into the link field. */
export type LinkHrefResult = { kind: "remove" } | { kind: "set"; href: string } | { kind: "invalid" };

/**
 * Turns the raw link-field value into an action:
 *
 * - empty → remove the link at the selection
 * - an allowed scheme (`https://`, `http://`, `mailto:`, `tel:`) or a site-relative `/path` → set as-is
 * - a bare host such as `example.com/page` → set with `https://` prepended
 * - anything else (`javascript:`, protocol-relative `//host`, spaces, `ftp://`, …) → invalid
 */
export function normalizeLinkHref(raw: string): LinkHrefResult {
    const value = raw.trim();
    if (value === "") return { kind: "remove" };
    if (/\s/.test(value) || value.startsWith("//")) return { kind: "invalid" };
    if (ALLOWED_LINK_HREF.test(value)) return { kind: "set", href: value };
    if (BARE_HOST.test(value)) return { kind: "set", href: `https://${value}` };
    return { kind: "invalid" };
}

/**
 * Visible text for a link inserted at a bare cursor: the address without its `mailto:` / `tel:`
 * scheme, so the paragraph reads `shop@example.com` rather than `mailto:shop@example.com`.
 */
export function linkDisplayText(href: string): string {
    return href.replace(/^(?:mailto|tel):/i, "");
}
