/** The longest href a link may carry. */
export const MAX_HREF_LENGTH = 2048;

/**
 * Characters a link never carries: C0 / C1 controls (NUL breaks Postgres JSON, BEL and friends are
 * invisible), bidi embeddings / overrides / isolates and direction marks (they make a link read
 * differently than it goes), zero-width space, soft hyphen, line / paragraph separators and the BOM.
 * ZWNJ / ZWJ stay allowed: Persian slugs use them.
 */
// oxlint-disable-next-line no-control-regex -- matching control characters is the point: they are refused in links
export const UNSAFE_IN_LINK = /[\u0000-\u001F\u007F-\u009F\u00AD\u200B\u200E\u200F\u2028-\u202E\u2060-\u2069\uFEFF]/;

/**
 * A raw merchant href: an internal shop path (`/category/phones?sort=newest`; never `//host`, which
 * is protocol-relative, nor `/\host`, which some browsers treat the same) or an absolute `http(s)`
 * URL with a host and no `user:pass@` part. `javascript:`, `data:` and every other scheme are
 * refused. Returns the canonical href, or `null` when it is not acceptable.
 */
export function normalizeHref(raw: string): string | null {
    const value = raw.trim();
    if (value.length === 0 || value.length > MAX_HREF_LENGTH || /\s/.test(value)) return null;
    if (UNSAFE_IN_LINK.test(value)) return null;
    if (value.startsWith("/")) {
        if (value.startsWith("//") || value.startsWith("/\\")) return null;
        return value;
    }
    let url: URL;
    try {
        url = new URL(value);
    } catch {
        return null;
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.hostname.length === 0) return null;
    if (url.username !== "" || url.password !== "") return null;
    return url.toString();
}

/** A normalized internal shop path (starts with one `/`), or `null`. */
export function normalizePath(raw: string): string | null {
    const href = normalizeHref(raw);
    return href !== null && href.startsWith("/") ? href : null;
}

/** A normalized absolute `http(s)` URL, or `null`. */
export function normalizeExternal(raw: string): string | null {
    const href = normalizeHref(raw);
    return href !== null && !href.startsWith("/") ? href : null;
}

/** Whether an external href is plain `http:` (shown with a warning: shoppers get a "not secure" page). */
export function isInsecureHref(href: string): boolean {
    return href.toLowerCase().startsWith("http:");
}
