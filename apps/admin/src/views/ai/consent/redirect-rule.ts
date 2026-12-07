/**
 * The redirect rule (`docs/mcp.md` §4.1.6), the same one the API applies to CIMD documents, DCR and
 * `/oauth/authorize`. The consent page runs it again on the `redirect_to` an approve or deny answers
 * before `window.location.assign`, so a bad value never navigates the dashboard, even if the API
 * were wrong.
 *
 * A URI passes when it parses, carries no userinfo and no fragment, and its scheme is `https:`,
 * `http:` on a loopback host (`localhost`, `127.0.0.1`, `[::1]`), or a reverse-DNS private-use scheme
 * (RFC 8252 §7.1: it contains a `.`, e.g. `com.example.app:`). Everything else (`javascript:`,
 * `data:`, `file:`, plain `http:` elsewhere, single-word custom schemes) is refused.
 */

const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** RFC 3986 scheme syntax with at least one dot (reverse-DNS private-use scheme). */
const PRIVATE_USE_SCHEME = /^[a-z][a-z0-9+-]*(?:\.[a-z0-9+-]+)+:$/;

export function isAllowedRedirectUri(raw: string): boolean {
    if (typeof raw !== "string" || raw.length === 0 || raw.length > 2048) return false;
    if (raw.includes("#")) return false;
    /** C0 controls, space and DEL: `URL` would strip some of them silently. */
    // oxlint-disable-next-line eslint/no-control-regex -- matching control characters is the point: a URI carrying them is refused
    if (/[\u0000- \u007f]/.test(raw)) return false;
    let url: URL;
    try {
        url = new URL(raw);
    } catch {
        return false;
    }
    if (url.username !== "" || url.password !== "") return false;
    const scheme = url.protocol.toLowerCase();
    if (scheme === "https:") return url.hostname !== "";
    if (scheme === "http:") return LOOPBACK_HOSTS.has(url.hostname.toLowerCase());
    return PRIVATE_USE_SCHEME.test(scheme);
}
