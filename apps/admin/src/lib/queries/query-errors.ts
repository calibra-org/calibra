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
