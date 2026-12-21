/**
 * The editor BFF's rules (`app/api/editor/[...path]/route.ts`), pure so they are tested in
 * isolation. The browser editor never talks to the API: it calls `/api/editor/<path>` on the shop's
 * own origin, and only the routes in {@link EDITOR_ROUTES} are forwarded — never a blind proxy.
 */

export type EditorBodyKind = "none" | "json" | "multipart";

export interface EditorRoute {
    method: "GET" | "PUT" | "POST" | "DELETE";
    /** Matched against the path after `/api/editor/`. */
    pattern: RegExp;
    /** The API path (`$1` / `$2` replaced by the first / second capture). */
    upstream: string;
    body: EditorBodyKind;
    /** Largest accepted body in bytes. */
    limit: number;
    /** Query parameters passed through (others are dropped). */
    query?: string[];
    /** A successful response ends the editor session (clear the cookie). */
    endsSession?: boolean;
}

const JSON_LIMIT = 300 * 1024;
/** A content page's draft: its document budget (192 KB) plus the request envelope. */
export const PAGE_JSON_LIMIT = 220 * 1024;
/** A content page id or version id in a path. */
const ID = "([1-9]\\d{0,17})";
const page = (rest: string) => new RegExp(`^pages/${ID}${rest}$`);
const MEDIA_LIMIT = 10 * 1024 * 1024;
const TABLE_QUERY = ["page", "limit", "sort[]", "filter[]"];

/** Every editor request the shop forwards to `/api/v1/composer/*`. */
export const EDITOR_ROUTES: readonly EditorRoute[] = [
    { method: "GET", pattern: /^session$/, upstream: "/api/v1/composer/session", body: "none", limit: 0 },
    { method: "DELETE", pattern: /^session$/, upstream: "/api/v1/composer/session", body: "none", limit: 0, endsSession: true },
    { method: "GET", pattern: /^design$/, upstream: "/api/v1/composer/design", body: "none", limit: 0 },
    { method: "PUT", pattern: /^design$/, upstream: "/api/v1/composer/design", body: "json", limit: JSON_LIMIT },
    { method: "POST", pattern: /^design\/discard$/, upstream: "/api/v1/composer/design/discard", body: "json", limit: 4096 },
    { method: "POST", pattern: /^publish$/, upstream: "/api/v1/composer/publish", body: "json", limit: 4096 },
    { method: "GET", pattern: /^versions$/, upstream: "/api/v1/composer/versions", body: "none", limit: 0, query: TABLE_QUERY },
    { method: "GET", pattern: /^versions\/(\d{1,18})$/, upstream: "/api/v1/composer/versions/$1", body: "none", limit: 0 },
    {
        method: "POST",
        pattern: /^versions\/(\d{1,18})\/restore$/,
        upstream: "/api/v1/composer/versions/$1/restore",
        body: "json",
        limit: 4096,
    },
    { method: "GET", pattern: /^pages$/, upstream: "/api/v1/composer/pages", body: "none", limit: 0 },
    { method: "POST", pattern: /^pages$/, upstream: "/api/v1/composer/pages", body: "json", limit: 2048 },
    { method: "GET", pattern: page("/design"), upstream: "/api/v1/composer/pages/$1/design", body: "none", limit: 0 },
    {
        method: "PUT",
        pattern: page("/design"),
        upstream: "/api/v1/composer/pages/$1/design",
        body: "json",
        limit: PAGE_JSON_LIMIT,
    },
    {
        method: "POST",
        pattern: page("/design/discard"),
        upstream: "/api/v1/composer/pages/$1/design/discard",
        body: "json",
        limit: 4096,
    },
    { method: "POST", pattern: page("/publish"), upstream: "/api/v1/composer/pages/$1/publish", body: "json", limit: 4096 },
    { method: "DELETE", pattern: page("/schedule"), upstream: "/api/v1/composer/pages/$1/schedule", body: "none", limit: 0 },
    {
        method: "GET",
        pattern: page("/versions"),
        upstream: "/api/v1/composer/pages/$1/versions",
        body: "none",
        limit: 0,
        query: TABLE_QUERY,
    },
    {
        method: "GET",
        pattern: page(`/versions/${ID}`),
        upstream: "/api/v1/composer/pages/$1/versions/$2",
        body: "none",
        limit: 0,
    },
    {
        method: "POST",
        pattern: page(`/versions/${ID}/restore`),
        upstream: "/api/v1/composer/pages/$1/versions/$2/restore",
        body: "json",
        limit: 4096,
    },
    { method: "POST", pattern: /^lock$/, upstream: "/api/v1/composer/lock", body: "json", limit: 1024 },
    { method: "POST", pattern: /^lock\/heartbeat$/, upstream: "/api/v1/composer/lock/heartbeat", body: "json", limit: 1024 },
    { method: "POST", pattern: /^lock\/takeover$/, upstream: "/api/v1/composer/lock/takeover", body: "json", limit: 1024 },
    { method: "DELETE", pattern: /^lock$/, upstream: "/api/v1/composer/lock", body: "none", limit: 0 },
    {
        method: "GET",
        pattern: /^pickers\/collections$/,
        upstream: "/api/v1/composer/pickers/collections",
        body: "none",
        limit: 0,
        query: ["q"],
    },
    {
        method: "GET",
        pattern: /^pickers\/categories$/,
        upstream: "/api/v1/composer/pickers/categories",
        body: "none",
        limit: 0,
        query: ["q"],
    },
    {
        method: "GET",
        pattern: /^links\/search$/,
        upstream: "/api/v1/composer/links/search",
        body: "none",
        limit: 0,
        query: ["q", "kinds", "parent", "limit"],
    },
    {
        method: "GET",
        pattern: /^links\/resolve$/,
        upstream: "/api/v1/composer/links/resolve",
        body: "none",
        limit: 0,
        query: ["refs", "path"],
    },
    { method: "POST", pattern: /^seals\/parse$/, upstream: "/api/v1/composer/seals/parse", body: "json", limit: 8192 },
    { method: "GET", pattern: /^samples$/, upstream: "/api/v1/composer/samples", body: "none", limit: 0 },
    {
        method: "GET",
        pattern: /^media$/,
        upstream: "/api/v1/composer/media",
        body: "none",
        limit: 0,
        query: [...TABLE_QUERY, "type", "q", "month"],
    },
    { method: "POST", pattern: /^media$/, upstream: "/api/v1/composer/media", body: "multipart", limit: MEDIA_LIMIT },
];

/** The route a request names, with its resolved upstream path, or `null` (404). */
export function matchEditorRoute(method: string, path: string): { route: EditorRoute; upstream: string } | null {
    for (const route of EDITOR_ROUTES) {
        if (route.method !== method) continue;
        const match = route.pattern.exec(path);
        if (match) return { route, upstream: route.upstream.replace("$1", match[1] ?? "").replace("$2", match[2] ?? "") };
    }
    return null;
}

export interface EditorRequestFacts {
    method: string;
    /** `Sec-Fetch-Site` as sent (browsers always send it on fetches). */
    secFetchSite: string | null;
    origin: string | null;
    /** The shop's public origin as the browser sees it (`https://<host>`). */
    publicOrigin: string | null;
    /** The `x-composer` marker header (forces a CORS preflight from any other site). */
    marker: string | null;
    contentType: string | null;
    contentLength: number | null;
}

export type EditorCheck = { ok: true } | { ok: false; status: 403 | 413 | 415; reason: string };

/**
 * Cross-site defences on every write (non-GET): same-origin fetch metadata, an exact `Origin`
 * match, the `x-composer: 1` marker, the expected content type and a body size cap. Reads only need
 * the marker (the cookie is SameSite=Strict and responses are JSON, never executable).
 */
export function checkEditorRequest(route: EditorRoute, facts: EditorRequestFacts): EditorCheck {
    if (facts.marker !== "1") return { ok: false, status: 403, reason: "marker" };
    if (facts.method === "GET") return { ok: true };
    if (facts.secFetchSite !== "same-origin") return { ok: false, status: 403, reason: "fetch-site" };
    if (!facts.origin || !facts.publicOrigin || facts.origin !== facts.publicOrigin)
        return { ok: false, status: 403, reason: "origin" };
    const type = (facts.contentType ?? "").split(";")[0]!.trim().toLowerCase();
    if (route.body === "json" && type !== "application/json") return { ok: false, status: 415, reason: "content-type" };
    if (route.body === "multipart" && type !== "multipart/form-data") return { ok: false, status: 415, reason: "content-type" };
    if (route.body === "none" && facts.contentLength !== null && facts.contentLength > 0)
        return { ok: false, status: 413, reason: "body" };
    if (facts.contentLength !== null && facts.contentLength > route.limit) return { ok: false, status: 413, reason: "size" };
    return { ok: true };
}

/**
 * The origin a same-origin browser request carries: the `Host` (the edge keeps it; tenant resolution
 * reads it too) with the scheme the shop is served on (`isSecureRequest`). `X-Forwarded-Host` is a
 * client-settable header, so it never shapes the origin a write is checked against. `null` when there
 * is no usable `Host`.
 */
export function publicOriginOf(headers: { get(name: string): string | null }, secure: boolean): string | null {
    const host = headers.get("host")?.trim().toLowerCase();
    if (!host || !/^[a-z0-9.-]+(:\d{1,5})?$/.test(host)) return null;
    return `${secure ? "https" : "http"}://${host}`;
}

/**
 * The one client IP to hand the API: `X-Real-IP`, which the edge (Caddy, `header_up X-Real-IP
 * {client_ip}`) overwrites on every request. The raw `X-Forwarded-For` is never passed on: without the
 * edge a client could rotate it past the API's per-IP limits. `null` when there is none (local dev).
 */
export function clientIpOf(headers: { get(name: string): string | null }): string | null {
    const ip = headers.get("x-real-ip")?.trim();
    return ip && /^[0-9a-fA-F:.]{2,45}$/.test(ip) ? ip : null;
}

/**
 * What an API call made for a shopper says about them, so the API's per-IP limits count the person and
 * not this server: {@link clientIpOf} as `X-Forwarded-For`, and, when asked, the browser's own
 * `User-Agent` (the sales-invoice view beacon, which the API ignores for link-preview fetchers).
 */
export function clientHeaders(
    headers: { get(name: string): string | null },
    options: { userAgent?: boolean } = {},
): Record<string, string> {
    const out: Record<string, string> = {};
    const ip = clientIpOf(headers);
    if (ip) out["x-forwarded-for"] = ip;
    const agent = options.userAgent ? headers.get("user-agent")?.slice(0, 1024) : null;
    if (agent) out["user-agent"] = agent;
    return out;
}

/**
 * Reads a request body up to `limit` bytes, giving up (and cancelling the stream) the moment it
 * goes past: a chunked upload with no `content-length` is never buffered whole. `null` = too large.
 */
export async function readLimited(body: ReadableStream<Uint8Array> | null, limit: number): Promise<Uint8Array | null> {
    if (!body) return new Uint8Array(0);
    const reader = body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > limit) {
            await reader.cancel().catch(() => undefined);
            return null;
        }
        chunks.push(value);
    }
    const out = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
        out.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return out;
}

/** Only the allowlisted query parameters survive the hop. */
export function forwardedQuery(route: EditorRoute, search: URLSearchParams): string {
    const out = new URLSearchParams();
    for (const [key, value] of search) if (route.query?.includes(key)) out.append(key, value);
    const text = out.toString();
    return text ? `?${text}` : "";
}

/** How deep a design document legitimately nests (document → pages → zones → section → settings → slides → text). */
export const MAX_JSON_DEPTH = 32;

/**
 * Whether a JSON body nests deeper than `max` arrays / objects (strings skipped, escapes honoured).
 * Checked before the body is forwarded: a pathologically deep document would otherwise overflow the
 * API's body parser (a 500 before any Composer validation runs). One linear pass, no parsing.
 */
export function jsonTooDeep(bytes: Uint8Array, max = MAX_JSON_DEPTH): boolean {
    let depth = 0;
    let inString = false;
    for (let i = 0; i < bytes.length; i += 1) {
        const c = bytes[i]!;
        if (inString) {
            if (c === 0x5c) i += 1;
            else if (c === 0x22) inString = false;
            continue;
        }
        if (c === 0x22) inString = true;
        else if (c === 0x7b || c === 0x5b) {
            depth += 1;
            if (depth > max) return true;
        } else if (c === 0x7d || c === 0x5d) depth -= 1;
    }
    return false;
}
