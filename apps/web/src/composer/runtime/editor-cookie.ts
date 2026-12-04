/**
 * The Composer editor session cookie: separate from the shopper session, httpOnly, Secure,
 * SameSite=Strict and host-only (`__Host-` prefix: no `Domain`, `Path=/`, `Secure` required). Plain
 * HTTP local dev (`*.shops.localhost:3000`) cannot set a `__Host-` cookie, so there the name drops
 * the prefix and `Secure` — never in production. Pure: the proxy, the route handlers and the tests
 * share it.
 */
export const EDITOR_COOKIE_SECURE = "__Host-raayti_editor";
export const EDITOR_COOKIE_INSECURE = "raayti_editor";

/** Rolling lifetime the shop re-sets on every editor response (the API enforces idle + 8h absolute). */
export const EDITOR_COOKIE_MAX_AGE = 60 * 60;

/** The editor's interface language (`fa` | `en`, the admin's), set by `/__editor/start`. */
export const EDITOR_UI_LOCALE_COOKIE = "raayti_editor_ui";

/** The editor interface language from the cookie value: `en` or the Persian default. */
export function editorUiLocale(value: string | undefined): "fa" | "en" {
    return value === "en" ? "en" : "fa";
}

/** The request header that marks a render as the editor's canvas frame (set by the proxy only). */
export const COMPOSER_FRAME_HEADER = "x-raayti-composer";

/** The query parameter the canvas iframe loads the real page with (`?_cmp=frame`). */
export const FRAME_PARAM = "_cmp";

/** With `?_cmp=frame`, `?_cmpv=<version id>` renders that published version (the editor's read-only preview). */
export const FRAME_VERSION_PARAM = "_cmpv";

/** The request header carrying the previewed version id (set by the proxy only, always overwritten). */
export const COMPOSER_VERSION_HEADER = "x-raayti-composer-version";

/**
 * With `?_cmpv=<id>`, `?_cmpt=page` says the id is a content page's version (`GET
 * /composer/pages/{id}/versions/{vid}`), not a design version.
 */
export const FRAME_VERSION_TARGET_PARAM = "_cmpt";

/** The request header carrying the previewed version's kind: `page` or empty (set by the proxy only, always overwritten). */
export const COMPOSER_VERSION_TARGET_HEADER = "x-raayti-composer-version-target";

/**
 * Next's Draft Mode cookie. `/__editor/start` turns Draft Mode on for the shop host, which makes every
 * `'use cache'` function re-run and store nothing for that browser: an editor never reads a
 * shopper's cached entry and never writes one. Its value is per build, not per shop, so the proxy
 * drops it from any request that carries no editor cookie (a copied value cannot force uncached
 * renders on another shop).
 */
export const DRAFT_MODE_COOKIE = "__prerender_bypass";

export function editorCookieName(secure: boolean): string {
    return secure ? EDITOR_COOKIE_SECURE : EDITOR_COOKIE_INSECURE;
}

export interface EditorCookieAttributes {
    name: string;
    httpOnly: true;
    secure: boolean;
    sameSite: "strict";
    path: "/";
    maxAge: number;
}

/** Every attribute of the editor cookie; `maxAge: 0` clears it. */
export function editorCookie(secure: boolean, maxAge = EDITOR_COOKIE_MAX_AGE): EditorCookieAttributes {
    return { name: editorCookieName(secure), httpOnly: true, secure, sameSite: "strict", path: "/", maxAge };
}

/**
 * Whether the shop is served over HTTPS, which decides between the `__Host-` + `Secure` cookie and
 * the plain dev one (and the scheme of the expected `Origin`). A production build is always secure:
 * `x-forwarded-proto` is a request header (Next even fills in `http` when it is missing), so it never
 * downgrades the cookie there. Only outside production, or with the explicit local-only opt-out
 * `RAAYTI_EDITOR_INSECURE_COOKIE=1` (a production build served over plain HTTP on a laptop), does
 * the edge's `x-forwarded-proto` decide.
 */
export function isSecureRequest(
    forwardedProto: string | null,
    production = process.env.NODE_ENV === "production",
    allowInsecure = process.env.RAAYTI_EDITOR_INSECURE_COOKIE === "1",
): boolean {
    if (production && !allowInsecure) return true;
    if (forwardedProto) return forwardedProto.split(",")[0]!.trim() === "https";
    return false;
}

/**
 * The editor token from a cookie jar. A production build reads only the `__Host-` name: the plain
 * name carries no host binding, so a sibling host on the shared apex could plant it with
 * `Domain=raayti.com` (cookie tossing). The plain name is read only where it is the one written —
 * a dev server, or the local `RAAYTI_EDITOR_INSECURE_COOKIE=1` opt-out (see {@link isSecureRequest}).
 */
export function editorTokenFrom(
    get: (name: string) => string | undefined,
    production = process.env.NODE_ENV === "production",
    allowInsecure = process.env.RAAYTI_EDITOR_INSECURE_COOKIE === "1",
): string | null {
    const secureOnly = production && !allowInsecure;
    const value = get(EDITOR_COOKIE_SECURE) ?? (secureOnly ? undefined : get(EDITOR_COOKIE_INSECURE));
    return value && value.startsWith("ces_") ? value : null;
}
