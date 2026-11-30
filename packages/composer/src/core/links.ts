/** The longest link a section or slide may carry. */
export const MAX_LINK_LENGTH = 2048;

/**
 * Characters a link never carries: C0 / C1 controls (NUL breaks Postgres JSON, BEL and friends are
 * invisible), bidi embeddings / overrides / isolates and direction marks (they make a link read
 * differently than it goes), zero-width space, soft hyphen, line / paragraph separators and the BOM.
 * ZWNJ / ZWJ stay allowed: Persian slugs use them.
 */
// oxlint-disable-next-line no-control-regex -- matching control characters is the point: they are refused in links
const UNSAFE_IN_LINK = /[\u0000-\u001F\u007F-\u009F\u00AD\u200B\u200E\u200F\u2028-\u202E\u2060-\u2069\uFEFF]/;

/**
 * A merchant link: an internal shop path (`/category/phones?sort=newest`; never `//host`, which is
 * protocol-relative, nor `/\host`, which some browsers treat the same) or an absolute `http(s)` URL
 * with a host and no `user:pass@` part. `javascript:`, `data:` and every other scheme are refused.
 * Returns the canonical link, or `null` when it is not acceptable. The API's banner code re-exports this.
 */
export function normalizeLink(raw: string): string | null {
    const value = raw.trim();
    if (value.length === 0 || value.length > MAX_LINK_LENGTH || /\s/.test(value)) return null;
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
