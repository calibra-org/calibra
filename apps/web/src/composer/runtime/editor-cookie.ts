/**
 * The Composer editor session cookie: separate from the shopper session, httpOnly, Secure,
 * SameSite=Strict and host-only (`__Host-` prefix: no `Domain`, `Path=/`, `Secure` required). Plain
 * HTTP local dev (`*.shops.localhost:3000`) cannot set a `__Host-` cookie, so there the name drops
 * the prefix and `Secure` — never in production. Pure: the proxy, the route handlers and the tests
 * share it.
 */
export const EDITOR_COOKIE_SECURE = "__Host-calibra_editor";
export const EDITOR_COOKIE_INSECURE = "calibra_editor";

/** Rolling lifetime the shop re-sets on every editor response (the API enforces idle + 8h absolute). */
export const EDITOR_COOKIE_MAX_AGE = 60 * 60;

/** The request header that marks a render as the editor's canvas frame (set by the proxy only). */
export const COMPOSER_FRAME_HEADER = "x-calibra-composer";

/** The query parameter the canvas iframe loads the real page with (`?_cmp=frame`). */
export const FRAME_PARAM = "_cmp";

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
 * Whether the browser reached the shop over HTTPS: the edge's `x-forwarded-proto` when present, else
 * production. Decides between the `__Host-` and the plain dev cookie.
 */
export function isSecureRequest(forwardedProto: string | null, production = process.env.NODE_ENV === "production"): boolean {
    if (forwardedProto) return forwardedProto.split(",")[0]!.trim() === "https";
    return production;
}

/** The editor token from a cookie jar, whichever of the two names it was set under. */
export function editorTokenFrom(get: (name: string) => string | undefined): string | null {
    const value = get(EDITOR_COOKIE_SECURE) ?? get(EDITOR_COOKIE_INSECURE);
    return value && value.startsWith("ces_") ? value : null;
}
