/** The longest link a section or slide may carry. */
export const MAX_LINK_LENGTH = 2048;

/**
 * A merchant link: an internal shop path (`/category/phones?sort=newest`; never `//host`, which is
 * protocol-relative, nor `/\host`, which some browsers treat the same) or an absolute `http(s)` URL
 * with a host. `javascript:`, `data:` and every other scheme are refused. Returns the canonical link,
 * or `null` when it is not acceptable. The API's banner code re-exports this.
 */
export function normalizeLink(raw: string): string | null {
    const value = raw.trim();
    if (value.length === 0 || value.length > MAX_LINK_LENGTH || /\s/.test(value)) return null;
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
    return url.toString();
}
