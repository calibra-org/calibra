/**
 * What the shop shell does when a background query fails in a way that is about the sign-in or the
 * membership, not the data (`docs/multi-workspace.md` §5.2.4). Pure, so the rules are unit tested;
 * `QueryProvider` wires them to `window`.
 */

/** The error codes that mean "your access to this shop changed while the page was open". */
const ACCESS_CHANGED: ReadonlySet<string> = new Set(["E_TENANT_NOT_FOUND", "E_ROLE_REQUIRED", "E_TENANT_UNAVAILABLE"]);

/** At most one access-change reload per tab per this window, so a broken shop never loops. */
export const ACCESS_RELOAD_WINDOW_MS = 60 * 1000;

/** The `sessionStorage` key holding the last access-change reload's time. */
export const ACCESS_RELOAD_MARKER = "raayti-admin:access-reload-at";

interface ErrorLike {
    status?: unknown;
    body?: unknown;
}

/** The first `errors[].code` (or a top-level `code`) of a proxy error's body, if any. */
export function errorCodeOf(error: unknown): string | null {
    const body = (error as ErrorLike | null)?.body;
    if (body === null || typeof body !== "object") return null;
    const errors = (body as { errors?: unknown }).errors;
    if (Array.isArray(errors)) {
        const code = (errors[0] as { code?: unknown } | undefined)?.code;
        if (typeof code === "string") return code;
    }
    const code = (body as { code?: unknown }).code;
    return typeof code === "string" ? code : null;
}

export type QueryErrorAction = { kind: "signIn"; href: string } | { kind: "reload" } | { kind: "none" };

export interface QueryErrorContext {
    /** `<html lang>`: the sign-in page keeps the operator's language. */
    locale: string;
    /** The current `pathname + search`, sent back as `next` so sign-in returns here. */
    current: string;
    /** `Date.now()`. */
    now: number;
    /** The marker's time, or `null` when this tab has not reloaded for an access change yet. */
    lastReloadAt: number | null;
}

/**
 * - **401**: the session is gone (the BFF already cleared it). Sign in again, then come back here.
 * - **404 `E_TENANT_NOT_FOUND`, 403 `E_ROLE_REQUIRED`, 503 `E_TENANT_UNAVAILABLE`**: the membership
 *   was removed, the role lowered, or the shop closed while the page was open. A full reload lets the
 *   server layout decide (not-found page, gated page, unavailable page), at most once a minute.
 * - Anything else is the screen's own error state.
 */
export function queryErrorAction(error: unknown, context: QueryErrorContext): QueryErrorAction {
    const status = (error as ErrorLike | null)?.status;
    if (status === 401) {
        const prefix = context.locale === "en" ? "/en" : "";
        return { kind: "signIn", href: `${prefix}/login?next=${encodeURIComponent(context.current)}` };
    }
    if (status !== 403 && status !== 404 && status !== 503) return { kind: "none" };
    const code = errorCodeOf(error);
    if (code === null || !ACCESS_CHANGED.has(code)) return { kind: "none" };
    if (context.lastReloadAt !== null && context.now - context.lastReloadAt < ACCESS_RELOAD_WINDOW_MS) return { kind: "none" };
    return { kind: "reload" };
}

/** The IndexedDB database of one account's cache for one shop, on one origin. */
export function queryStoreName(host: string, accountId: number | string, shop: string): string {
    return `raayti-admin-query-cache:${host}:${accountId}:${shop}`;
}

/** Every query-cache database of this origin starts with this (the sign-out cleanup deletes them). */
export function queryStorePrefix(host: string): string {
    return `raayti-admin-query-cache:${host}:`;
}

/**
 * One API call that failed in this tab, remembered for a support ticket's «اطلاعات پیوست‌شده»
 * (`docs/support.md` §2 step 8). Only what helps the team find the request in the logs: the request
 * id, status, error code, method and path (never the query string, which can carry tokens).
 */
export interface FailedRequest {
    request_id: string | null;
    status: number | null;
    code: string | null;
    method: string | null;
    path: string | null;
    at: string;
}

/** How many failed calls the ring buffer keeps (the ticket sends the last five). */
export const FAILED_REQUESTS_MAX = 5;

let failedRequests: FailedRequest[] = [];

/** The same-origin proxy prefix (`/api/admin/<shop>`) a path loses before it is remembered. */
const PROXY_PREFIX = /^\/api\/admin\/[^/]+/;

/** The API's refusals once a plan is full: `E_PLAN_PRODUCTS`, `E_PLAN_STORAGE`. */
const PLAN_REFUSAL = /^E_PLAN_(PRODUCTS|STORAGE)$/;

let onPlanRefusal: ((message: string) => void) | null = null;

/** The shell shows one notice for every screen that can meet a plan limit; returns how to stop listening. */
export function listenForPlanRefusals(listener: (message: string) => void): () => void {
    onPlanRefusal = listener;
    return () => {
        if (onPlanRefusal === listener) onPlanRefusal = null;
    };
}

function reportPlanRefusal(body: unknown): void {
    if (!PLAN_REFUSAL.test(errorCodeOf({ body }) ?? "")) return;
    const message = (body as { errors?: { message?: unknown }[] }).errors?.[0]?.message;
    if (typeof message === "string") onPlanRefusal?.(message);
}

/** Remembers a failed call (newest last); 401s and aborted requests are not problems to report. */
export function recordFailedRequest(entry: {
    url: string;
    method: string;
    status: number;
    body?: unknown;
    requestId?: string | null;
}): void {
    if (entry.status === 401 || entry.status === 0) return;
    reportPlanRefusal(entry.body);
    let path: string | null = null;
    try {
        path = new URL(entry.url, "http://local").pathname.replace(PROXY_PREFIX, "") || "/";
    } catch {
        path = null;
    }
    failedRequests = [
        ...failedRequests,
        {
            request_id: entry.requestId ?? null,
            status: entry.status,
            code: errorCodeOf({ body: entry.body }),
            method: entry.method.toUpperCase(),
            path,
            at: new Date().toISOString(),
        },
    ].slice(-FAILED_REQUESTS_MAX);
}

/** The failed calls of this tab, oldest first. */
export function recentFailedRequests(): readonly FailedRequest[] {
    return failedRequests;
}

/** Test seam: forget every remembered failure. */
export function clearFailedRequests(): void {
    failedRequests = [];
}
