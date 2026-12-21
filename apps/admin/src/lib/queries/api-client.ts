"use client";

import { readCsrfCookie } from "#/lib/cookie-names";
import { recordFailedRequest } from "#/lib/queries/query-errors";

/**
 * Browser fetch helpers for the same-origin proxies. Shop calls go through `/api/admin/<shop>/...`
 * (the shop is in the URL, so download anchors work too), account calls through `/api/staff/...`;
 * the bearer token stays on the server and CORS never enters the picture. Mutations include the
 * double-submit `X-CSRF-Token` header.
 *
 * **The shop of a mutation is captured when its hook renders, not when it fires**
 * (`docs/multi-workspace.md` §5.2.3): `apiMutate` and `apiUpload` take a required `shop`, which each
 * hook reads from `useShopSlug()`. A settle-then-persist flush that runs on unmount, after another
 * shop's provider took over, therefore still writes to its own shop. Only `apiGet` may fall back to
 * the module-level active shop the `ShopProvider` sets.
 */

let activeShop: string | null = null;

/** Called synchronously by `ShopProvider` before its children render. */
export function setActiveShop(shop: string | null): void {
    activeShop = shop;
}

/** The shop the current shell renders, or `null` on account pages. */
export function getActiveShop(): string | null {
    return activeShop;
}

function requireShop(shop: string | null | undefined): string {
    const resolved = shop ?? activeShop;
    if (!resolved) throw new ProxyError("no active shop for an admin API call", 0);
    return resolved;
}

class ProxyError extends Error {
    constructor(
        message: string,
        readonly status: number,
        readonly body?: unknown,
        /** The API's `X-Request-Id` for the failed call, when the proxy passed it on. */
        readonly requestId: string | null = null,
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
    return readCsrfCookie();
}

type QueryValue = string | number | boolean | undefined | null | ReadonlyArray<string | number | boolean>;

/**
 * Same-origin proxy URL for an admin API path + query (array values repeat the key), under `shop`
 * (default: the active shop). Use it for download anchors and hand-built requests.
 */
export function adminProxyUrl(path: string, query?: Record<string, QueryValue>, shop?: string): string {
    return buildUrl(`/api/admin/${encodeURIComponent(requireShop(shop))}`, path, query);
}

/** Same-origin proxy URL for an account-level path (`/api/v1/staff/<path>`). */
export function staffProxyUrl(path: string, query?: Record<string, QueryValue>): string {
    return buildUrl("/api/staff", path, query);
}

function buildUrl(prefix: string, path: string, query?: Record<string, QueryValue>): string {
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
    return qs.length > 0 ? `${prefix}/${cleaned}?${qs}` : `${prefix}/${cleaned}`;
}

export interface ApiFetchOptions {
    locale: string;
    query?: Record<string, QueryValue>;
    signal?: AbortSignal;
    /** The shop to read from; defaults to the active shop. */
    shop?: string;
}

/** GET against the admin proxy. Throws {@link ProxyError} on non-2xx responses. */
export async function apiGet<T>(path: string, options: ApiFetchOptions): Promise<T> {
    const res = await fetch(adminProxyUrl(path, options.query, options.shop), {
        method: "GET",
        headers: { "accept-language": options.locale, accept: "application/json" },
        signal: options.signal,
    });
    return readResponse<T>(res, "GET");
}

export interface ApiMutationOptions extends ApiFetchOptions {
    /** The shop captured when the hook rendered (`useShopSlug()`); never the module default. */
    shop: string;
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
    return sendMutation<T>(method, adminProxyUrl(path, options.query, requireExplicitShop(options.shop)), options);
}

/** A mutation must name its shop; an empty value is a programming error, not a fallback. */
function requireExplicitShop(shop: string): string {
    if (!shop) throw new ProxyError("an admin mutation needs its shop", 0);
    return shop;
}

async function sendMutation<T>(method: MutationMethod, url: string, options: Omit<ApiMutationOptions, "shop">): Promise<T> {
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
    const res = await fetch(url, {
        method,
        headers,
        body,
        signal: options.signal,
    });
    return readResponse<T>(res, method);
}

export interface ApiUploadOptions {
    locale: string;
    /** The shop captured when the hook rendered (`useShopSlug()`). */
    shop: string;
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
    if (!options.shop) return Promise.reject(new ProxyError("an admin upload needs its shop", 0));
    return sendUpload<T>(adminProxyUrl(path, undefined, options.shop), body, options);
}

function sendUpload<T>(
    url: string,
    body: FormData,
    options: Omit<ApiUploadOptions, "shop">,
    method: "POST" | "PUT" = "POST",
): Promise<T> {
    const csrf = getCsrfToken();
    if (csrf === undefined) return Promise.reject(new ProxyError("missing csrf token cookie", 403));
    return new Promise<T>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open(method, url);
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
            const requestId = xhr.getResponseHeader("x-request-id");
            recordFailedRequest({ url, method, status: xhr.status, body: parsed, requestId });
            reject(new ProxyError(`admin proxy returned ${xhr.status}`, xhr.status, parsed, requestId));
        });
        xhr.addEventListener("error", () => reject(new ProxyError("network error", 0)));
        xhr.addEventListener("abort", () => reject(new ProxyError("aborted", 0)));
        xhr.send(body);
    });
}

/** GET against the account proxy (`/api/staff/...`): the signed-in account, never a shop. */
export async function staffGet<T>(path: string, options: Omit<ApiFetchOptions, "shop">): Promise<T> {
    const res = await fetch(staffProxyUrl(path, options.query), {
        method: "GET",
        headers: { "accept-language": options.locale, accept: "application/json" },
        signal: options.signal,
    });
    return readResponse<T>(res, "GET");
}

/** A mutation against the account proxy (profile, invitations, shop creation, re-auth). */
export async function staffMutate<T>(
    method: MutationMethod,
    path: string,
    options: Omit<ApiMutationOptions, "shop">,
): Promise<T> {
    return sendMutation<T>(method, staffProxyUrl(path, options.query), options);
}

/** A multipart upload against the account proxy (`PUT /staff/me/avatar`). */
export function staffUpload<T>(
    path: string,
    body: FormData,
    options: Omit<ApiUploadOptions, "shop">,
    method: "POST" | "PUT" = "PUT",
): Promise<T> {
    return sendUpload<T>(staffProxyUrl(path), body, options, method);
}

async function readResponse<T>(res: Response, method: string): Promise<T> {
    if (!res.ok) {
        let parsed: unknown;
        try {
            parsed = await res.json();
        } catch {
            parsed = await res.text();
        }
        const requestId = res.headers.get("x-request-id");
        recordFailedRequest({ url: res.url, method, status: res.status, body: parsed, requestId });
        throw new ProxyError(`admin proxy returned ${res.status}`, res.status, parsed, requestId);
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

/** The API's request id of a failed proxy call (for «گزارش به پشتیبانی»), if known. */
export function proxyErrorRequestId(error: unknown): string | null {
    return error instanceof ProxyError ? error.requestId : null;
}

/** HTTP status of a failed proxy call, or `undefined` for network / non-proxy errors. */
export function proxyErrorStatus(error: unknown): number | undefined {
    return error instanceof ProxyError ? error.status : undefined;
}

export { ProxyError };
