import { routes } from "#/lib/routes";
/** Only same-site relative paths are accepted as a post-login destination (no open redirect). */
export function safeNext(raw: string | string[] | undefined, fallback = routes.account.overview.generate()): string {
    const value = Array.isArray(raw) ? raw[0] : raw;
    if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return fallback;
    return value;
}

/**
 * The post-login destination named by a page's query string (`?next=`), checked by {@link safeNext}.
 * The sign-in forms read it from `window.location.search` when the code is verified, so the sign-in
 * page needs no request data and stays in the cached shell.
 */
export function nextFromSearch(search: string, fallback = routes.account.overview.generate()): string {
    return safeNext(new URLSearchParams(search).get("next") ?? undefined, fallback);
}
