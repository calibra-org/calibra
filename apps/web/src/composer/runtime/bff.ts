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
    /** The API path (`$1` replaced by the first capture). */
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
    { method: "GET", pattern: /^samples$/, upstream: "/api/v1/composer/samples", body: "none", limit: 0 },
    { method: "GET", pattern: /^legacy-slides$/, upstream: "/api/v1/composer/legacy-slides", body: "none", limit: 0 },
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
        if (match) return { route, upstream: route.upstream.replace("$1", match[1] ?? "") };
    }
    return null;
}

export interface EditorRequestFacts {
    method: string;
    /** `Sec-Fetch-Site` as sent (browsers always send it on fetches). */
    secFetchSite: string | null;
    origin: string | null;
    /** The shop's public origin as the browser sees it (`https://<host>`). */
    publicOrigin: string;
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
    if (!facts.origin || facts.origin !== facts.publicOrigin) return { ok: false, status: 403, reason: "origin" };
    const type = (facts.contentType ?? "").split(";")[0]!.trim().toLowerCase();
    if (route.body === "json" && type !== "application/json") return { ok: false, status: 415, reason: "content-type" };
    if (route.body === "multipart" && type !== "multipart/form-data") return { ok: false, status: 415, reason: "content-type" };
    if (route.body === "none" && facts.contentLength !== null && facts.contentLength > 0)
        return { ok: false, status: 413, reason: "body" };
    if (facts.contentLength !== null && facts.contentLength > route.limit) return { ok: false, status: 413, reason: "size" };
    return { ok: true };
}

/** The public origin from the edge's forwarded headers (Caddy / the dev server). */
export function publicOriginOf(headers: { get(name: string): string | null }, fallback: string): string {
    const host = headers.get("x-forwarded-host") ?? headers.get("host");
    if (!host) return fallback;
    const proto = (headers.get("x-forwarded-proto") ?? new URL(fallback).protocol.replace(":", "")).split(",")[0]!.trim();
    return `${proto}://${host.split(",")[0]!.trim()}`;
}

/** Only the allowlisted query parameters survive the hop. */
export function forwardedQuery(route: EditorRoute, search: URLSearchParams): string {
    const out = new URLSearchParams();
    for (const [key, value] of search) if (route.query?.includes(key)) out.append(key, value);
    const text = out.toString();
    return text ? `?${text}` : "";
}
