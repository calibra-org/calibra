/**
 * The redirect rule of the MCP authorization server (`docs/mcp.md` §4.1.6), applied to CIMD
 * documents, DCR registrations, `/oauth/authorize` and (mirrored) the dashboard before it navigates:
 *
 *  - the URI parses, has no userinfo and no fragment, and is at most 2,048 characters;
 *  - the scheme is `https:`, or `http:` on a loopback host (`localhost`, `127.0.0.1`, `[::1]`), or a
 *    reverse-DNS private-use scheme (RFC 8252 §7.1: contains a dot, e.g. `com.example.app:`).
 *
 * Everything else (`javascript:`, `data:`, `file:`, plain `http:` elsewhere, one-word custom schemes)
 * is refused.
 */

const MAX_LENGTH = 2048;
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const PRIVATE_SCHEME = /^[a-z][a-z0-9+-]*(\.[a-z0-9+-]+)+$/;

function parse(raw: unknown): URL | null {
    if (typeof raw !== "string" || raw.length === 0 || raw.length > MAX_LENGTH) return null;
    if (raw.includes("#")) return null;
    try {
        return new URL(raw);
    } catch {
        return null;
    }
}

/** Whether `url` is plain `http:` to a loopback host (RFC 8252 §7.3). */
function isLoopbackUrl(url: URL): boolean {
    return url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname.toLowerCase());
}

/** Whether `raw` passes the redirect rule. */
export function isAllowedRedirectUri(raw: unknown): raw is string {
    const url = parse(raw);
    if (url === null) return false;
    if (url.username !== "" || url.password !== "") return false;
    if (url.protocol === "https:") return url.hostname !== "";
    if (url.protocol === "http:") return isLoopbackUrl(url);
    return PRIVATE_SCHEME.test(url.protocol.slice(0, -1).toLowerCase());
}

/** Whether `raw` is a loopback redirect (a client that runs on the member's own computer). */
export function isLoopbackRedirect(raw: string): boolean {
    const url = parse(raw);
    return url !== null && isLoopbackUrl(url);
}

/**
 * Whether `given` matches one of `registered`: exactly, or, for a loopback redirect, with the same
 * scheme, host, path and query on any port (RFC 8252 §7.3: native apps pick a free port at run time).
 */
export function redirectUriMatches(registered: readonly string[], given: string): boolean {
    if (!isAllowedRedirectUri(given)) return false;
    if (registered.includes(given)) return true;
    const url = parse(given)!;
    if (!isLoopbackUrl(url)) return false;
    return registered.some((candidate) => {
        const other = parse(candidate);
        return (
            other !== null &&
            isLoopbackUrl(other) &&
            other.hostname.toLowerCase() === url.hostname.toLowerCase() &&
            other.pathname === url.pathname &&
            other.search === url.search
        );
    });
}

/**
 * What the consent page shows as the app's identity for an unverified client: the redirect host
 * (`claude.ai`, `localhost`), or the private-use scheme itself (`com.example.app`).
 */
export function redirectHost(raw: string): string {
    const url = parse(raw);
    if (url === null) return "";
    if (url.protocol === "https:" || url.protocol === "http:") return url.hostname.toLowerCase();
    return url.protocol.slice(0, -1).toLowerCase();
}

/**
 * `redirect_uri` with the authorization response parameters added (RFC 6749 §4.1.2, RFC 9207 `iss`).
 * Parameters with an `undefined` or `null` value are left out; existing query parameters are kept.
 */
export function withResponseParams(redirectUri: string, params: Record<string, string | null | undefined>): string {
    const url = new URL(redirectUri);
    for (const [key, value] of Object.entries(params)) {
        if (value !== null && value !== undefined) url.searchParams.set(key, value);
    }
    return url.toString();
}
