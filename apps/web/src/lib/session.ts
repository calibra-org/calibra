import "server-only";
import { cookies, headers } from "next/headers";

import { editorTokenFrom, isSecureRequest } from "#/composer/runtime/editor-cookie";
import { SESSION_COOKIE } from "#/lib/account-gate";
import { hostCookiesEnabled, shopCookieName } from "#/lib/cookie-names";
import { DELIVER_TO_COOKIE, type DeliverTo, parseDeliverTo, serializeDeliverTo } from "#/lib/deliver-to";

/**
 * Storefront-domain cookies. The browser never talks to the API directly: every call goes through
 * this server (RSC, server actions, route handlers), which forwards the shopper's credentials.
 *
 * - {@link SESSION_COOKIE} holds the API bearer token minted by OTP verify. httpOnly, so page
 *   scripts can never read it.
 * - {@link CART_COOKIE} mirrors the API's own anonymous `cart_token` cookie ({@link API_CART_COOKIE}):
 *   the API sets it on its response to this server, and we re-issue it on the shop's domain so the
 *   next request carries it.
 *
 * In production every one is `__Host-` prefixed and Secure (`lib/cookie-names.ts`), so no sibling
 * host on the shared apex can plant or shadow it.
 */
export { SESSION_COOKIE };
export const CART_COOKIE = shopCookieName("cart_token");
/** The cart cookie's name on the API's own (server-to-server) wire; never set in a browser. */
export const API_CART_COOKIE = "cart_token";

const THIRTY_DAYS = 60 * 60 * 24 * 30;

/** A `__Host-` cookie must be Secure, so a prefixed build always is; otherwise the edge decides. */
async function secureRequest(): Promise<boolean> {
    if (hostCookiesEnabled()) return true;
    const store = await headers();
    const proto = store.get("x-forwarded-proto");
    if (proto) return proto.split(",")[0]!.trim() === "https";
    return false;
}

/**
 * Expire a cookie with the attributes it was set with: a deletion of a `__Host-` cookie that lacks
 * `Secure` is refused by the browser, so `cookies().delete(name)` alone would never sign anyone out.
 */
async function expireCookie(store: Awaited<ReturnType<typeof cookies>>, name: string): Promise<void> {
    store.set(name, "", { httpOnly: true, sameSite: "lax", secure: await secureRequest(), path: "/", maxAge: 0 });
}

/** The bearer token of the signed-in shopper, if any. */
export async function sessionToken(): Promise<string | null> {
    const store = await cookies();
    return store.get(SESSION_COOKIE)?.value ?? null;
}

/** The anonymous cart token, if this browser has one. */
export async function cartToken(): Promise<string | null> {
    const store = await cookies();
    return store.get(CART_COOKIE)?.value ?? null;
}

/** Persist a freshly minted session (server actions / route handlers only). */
export async function setSession(token: string, expiresAt: string | null | undefined): Promise<void> {
    const store = await cookies();
    const expiry = expiresAt ? Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000) : THIRTY_DAYS;
    store.set(SESSION_COOKIE, token, {
        httpOnly: true,
        sameSite: "lax",
        secure: await secureRequest(),
        path: "/",
        maxAge: Math.max(60, Math.min(expiry, THIRTY_DAYS)),
    });
}

/** Forget the session (logout, or a token the API no longer accepts). */
export async function clearSession(): Promise<void> {
    const store = await cookies();
    await expireCookie(store, SESSION_COOKIE);
}

/** The shopper's "deliver to" choice (see `lib/deliver-to.ts`). */
export async function deliverTo(): Promise<DeliverTo> {
    const store = await cookies();
    return parseDeliverTo(store.get(DELIVER_TO_COOKIE)?.value);
}

/** Remember the "deliver to" choice for a year (server actions only). Not httpOnly-sensitive: ids only. */
export async function setDeliverTo(value: DeliverTo): Promise<void> {
    const store = await cookies();
    store.set(DELIVER_TO_COOKIE, serializeDeliverTo(value), {
        httpOnly: true,
        sameSite: "lax",
        secure: await secureRequest(),
        path: "/",
        maxAge: 60 * 60 * 24 * 365,
    });
}

/**
 * Mirror the API's `cart_token` cookie onto the shop's domain. Cookies can only be written from a
 * server action or route handler; during a plain render the write throws and is skipped on purpose
 * (renders never create carts — see `getCart()`).
 */
export async function persistCartToken(token: string | null): Promise<void> {
    try {
        const store = await cookies();
        if (token === null) {
            await expireCookie(store, CART_COOKIE);
            return;
        }
        store.set(CART_COOKIE, token, {
            httpOnly: true,
            sameSite: "lax",
            secure: await secureRequest(),
            path: "/",
            maxAge: THIRTY_DAYS,
        });
    } catch {
        /** Called during a render, where cookies are read-only. */
    }
}

/**
 * The Composer editor session token (`__Host-raayti_editor`, or the plain dev name), if this
 * browser holds one. Separate from the shopper session: neither affects the other.
 */
export async function editorToken(): Promise<string | null> {
    const store = await cookies();
    return editorTokenFrom((name) => store.get(name)?.value);
}

/** Whether this request reached the shop over HTTPS (decides the editor cookie's name + `Secure`). */
export async function secureEditorRequest(): Promise<boolean> {
    const store = await headers();
    return isSecureRequest(store.get("x-forwarded-proto"));
}
