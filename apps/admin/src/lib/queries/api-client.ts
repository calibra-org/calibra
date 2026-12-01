"use client";

/**
 * Browser fetch helpers for the same-origin admin proxy. Every call goes through `/api/admin/...`
 * so the bearer token stays on the server and CORS never enters the picture. Mutations include the
 * double-submit `X-CSRF-Token` header.
 */

class ProxyError extends Error {
    constructor(
        message: string,
        readonly status: number,
        readonly body?: unknown,
    ) {
        super(message);
        this.name = "ProxyError";
    }
}

/**
 * Reads the double-submit CSRF token from `document.cookie`. The cookie is set on login (server
 * action, name `admin_csrf`) and survives until logout / session expiry. Returns `undefined` only
 * in SSR contexts where `document` is not defined — every mutation hook must run in the browser.
 */
export function getCsrfToken(): string | undefined {
    if (typeof document === "undefined") return undefined;
    const match = document.cookie.match(/(?:^|;\s*)admin_csrf=([^;]+)/);
    return match ? decodeURIComponent(match[1]) : undefined;
}

type QueryValue = string | number | boolean | undefined | null | ReadonlyArray<string | number | boolean>;

/** Same-origin proxy URL for an admin API path + query (array values repeat the key). */
export function adminProxyUrl(path: string, query?: Record<string, QueryValue>): string {
    return buildUrl(path, query);
}

function buildUrl(path: string, query?: Record<string, QueryValue>): string {
    const search = new URLSearchParams();
    for (const [k, v] of Object.entries(query ?? {})) {
        if (v === undefined || v === null) continue;
        if (Array.isArray(v)) {
            for (const item of v) search.append(k, String(item));
            continue;
        }
        search.set(k, String(v));
    }
    const qs = search.toString();
    const cleaned = path.replace(/^\/+/, "");
    return qs.length > 0 ? `/api/admin/${cleaned}?${qs}` : `/api/admin/${cleaned}`;
}

export interface ApiFetchOptions {
    locale: string;
    query?: Record<string, QueryValue>;
    signal?: AbortSignal;
}

/** GET against the admin proxy. Throws {@link ProxyError} on non-2xx responses. */
export async function apiGet<T>(path: string, options: ApiFetchOptions): Promise<T> {
    const res = await fetch(buildUrl(path, options.query), {
        method: "GET",
        headers: { "accept-language": options.locale, accept: "application/json" },
        signal: options.signal,
    });
    return readResponse<T>(res);
}

export interface ApiMutationOptions extends ApiFetchOptions {
    body?: unknown;
    /** Optional `If-Match` header value — forwarded to the api for optimistic concurrency checks. */
    ifMatch?: string;
}

export type MutationMethod = "POST" | "PUT" | "PATCH" | "DELETE";

/**
 * Sends a mutation through the proxy. Stamps `X-CSRF-Token` from `document.cookie` and
 * serializes a JSON body when provided; passes `null`/`undefined` bodies through as empty.
 */
export async function apiMutate<T>(method: MutationMethod, path: string, options: ApiMutationOptions): Promise<T> {
    const csrf = getCsrfToken();
    if (csrf === undefined) {
        throw new ProxyError("missing csrf token cookie", 403);
    }
    const headers: Record<string, string> = {
        "accept-language": options.locale,
        accept: "application/json",
        "x-csrf-token": csrf,
    };
    if (typeof options.ifMatch === "string" && options.ifMatch.length > 0) {
        headers["if-match"] = options.ifMatch;
    }
    let body: BodyInit | undefined;
    if (options.body !== undefined && options.body !== null) {
        headers["content-type"] = "application/json";
        body = JSON.stringify(options.body);
    }
    const res = await fetch(buildUrl(path, options.query), {
        method,
        headers,
        body,
        signal: options.signal,
    });
    return readResponse<T>(res);
}

export interface ApiUploadOptions {
    locale: string;
    /** Called with 0–100 as the request body uploads. */
    onProgress?: (percent: number) => void;
}

/**
 * Multipart POST through the proxy with upload progress. `fetch` exposes no upload progress, so
 * this wraps `XMLHttpRequest`; the proxy forwards the raw body upstream. Stamps `X-CSRF-Token` like
 * {@link apiMutate} and rejects with a {@link ProxyError} carrying the parsed error body, so
 * {@link proxyErrorMessage} works on upload failures too.
 */
export function apiUpload<T>(path: string, body: FormData, options: ApiUploadOptions): Promise<T> {
    const csrf = getCsrfToken();
    if (csrf === undefined) return Promise.reject(new ProxyError("missing csrf token cookie", 403));
    return new Promise<T>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", buildUrl(path));
        xhr.setRequestHeader("accept-language", options.locale);
        xhr.setRequestHeader("accept", "application/json");
        xhr.setRequestHeader("x-csrf-token", csrf);
        xhr.upload.addEventListener("progress", (event) => {
            if (!event.lengthComputable || options.onProgress === undefined) return;
            options.onProgress(Math.round((event.loaded / event.total) * 100));
        });
        xhr.addEventListener("load", () => {
            let parsed: unknown = xhr.responseText;
            try {
                parsed = JSON.parse(xhr.responseText);
            } catch {
                /** Non-JSON body (a proxy or gateway error page) — keep the raw text. */
            }
            if (xhr.status >= 200 && xhr.status < 300) {
                resolve(parsed as T);
                return;
            }
            reject(new ProxyError(`admin proxy returned ${xhr.status}`, xhr.status, parsed));
        });
        xhr.addEventListener("error", () => reject(new ProxyError("network error", 0)));
        xhr.addEventListener("abort", () => reject(new ProxyError("aborted", 0)));
        xhr.send(body);
    });
}

async function readResponse<T>(res: Response): Promise<T> {
    if (!res.ok) {
        let parsed: unknown;
        try {
            parsed = await res.json();
        } catch {
            parsed = await res.text();
        }
        throw new ProxyError(`admin proxy returned ${res.status}`, res.status, parsed);
    }
    /** 204 responses (e.g. successful DELETE) ship no body — return undefined for callers that expect a value. */
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
}

/**
 * Pulls the operator-facing message out of a failed proxy call — the API's
 * `{ errors: [{ message, code }] }` envelope (VineJS 422s and domain errors alike), falling back to
 * a top-level `message`. Returns `undefined` when the body carries nothing readable so callers can
 * substitute their own translated copy.
 */
export function proxyErrorMessage(error: unknown): string | undefined {
    if (!(error instanceof ProxyError)) return undefined;
    const body = error.body as { errors?: Array<{ message?: unknown }>; message?: unknown } | undefined;
    const first = body?.errors?.[0]?.message;
    if (typeof first === "string" && first.length > 0) return first;
    if (typeof body?.message === "string" && body.message.length > 0) return body.message;
    return undefined;
}

/** HTTP status of a failed proxy call, or `undefined` for network / non-proxy errors. */
export function proxyErrorStatus(error: unknown): number | undefined {
    return error instanceof ProxyError ? error.status : undefined;
}

export { ProxyError };
