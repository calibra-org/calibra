import { randomUUID } from "node:crypto";

import {
    CSRF_COOKIE,
    IMPERSONATION_COOKIE,
    INVITE_COOKIE,
    LAST_SHOP_COOKIE,
    SECURE_COOKIES,
    SESSION_COOKIE,
    WELCOME_COOKIE,
} from "./cookie-names";

/**
 * The one place that writes the panel's cookies (`docs/multi-workspace.md` §2.3). Every write is
 * host-only, `Path=/` and `SameSite=Lax`, and `Secure` in production builds, where the names carry
 * the `__Host-` prefix. Server actions pass `await cookies()`, route handlers pass
 * `response.cookies`.
 */

/** The `set` both `cookies()` (in an action or route) and `NextResponse.cookies` offer. */
export interface CookieWriter {
    set(
        name: string,
        value: string,
        options?: { httpOnly?: boolean; sameSite?: "lax" | "strict" | "none"; path?: string; secure?: boolean; maxAge?: number },
    ): unknown;
}

/** The global session: same lifetime as before the single host, 7 days. */
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;
/** Console impersonation tokens live 30 minutes; the cookie never outlives them. */
export const IMPERSONATION_MAX_AGE_SECONDS = 60 * 30;
const LAST_SHOP_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;
const INVITE_MAX_AGE_SECONDS = 60 * 15;
export const WELCOME_MAX_AGE_SECONDS = 60 * 10;

const base = () => ({ path: "/", secure: SECURE_COOKIES, sameSite: "lax" as const });

/** What the session cookie holds. */
export interface SessionCookie {
    token: string;
    accountId: number;
    email: string;
    displayName: string;
}

/** What the impersonation cookie holds. */
export interface ImpersonationCookie {
    token: string;
    shop: string;
    operatorId: number;
    /** Epoch milliseconds. */
    expiresAt: number;
}

function expire(store: CookieWriter, name: string): void {
    store.set(name, "", { ...base(), maxAge: 0 });
}

/** Writes the session and a fresh double-submit CSRF value (readable by client JS). */
export function writeSession(store: CookieWriter, session: SessionCookie, csrfToken: string = randomUUID()): void {
    store.set(SESSION_COOKIE, JSON.stringify(session), { ...base(), httpOnly: true, maxAge: SESSION_MAX_AGE_SECONDS });
    store.set(CSRF_COOKIE, csrfToken, { ...base(), httpOnly: false, maxAge: SESSION_MAX_AGE_SECONDS });
}

/** Signs the browser out: session, CSRF, impersonation and the last-shop hint. */
export function clearSession(store: CookieWriter): void {
    expire(store, SESSION_COOKIE);
    expire(store, CSRF_COOKIE);
    expire(store, IMPERSONATION_COOKIE);
    expire(store, LAST_SHOP_COOKIE);
}

/**
 * Drops the person's own session after the API refused its token (a 401), and nothing else: a live
 * impersonation in the same browser keeps its cookie, and the CSRF value it needs, because clearing
 * an impersonation cookie without revoking its token on the API would leave that token usable. Only
 * a deliberate sign-out (`clearSession`, after `revokeImpersonation`) drops both.
 */
export function clearOwnSession(store: CookieWriter, keepCsrf: boolean): void {
    expire(store, SESSION_COOKIE);
    expire(store, LAST_SHOP_COOKIE);
    if (!keepCsrf) expire(store, CSRF_COOKIE);
}

/**
 * Writes the impersonation cookie. A browser with no session of its own also gets a CSRF value, so
 * the impersonated shop's mutations pass the BFF's double-submit check.
 */
export function writeImpersonation(store: CookieWriter, value: ImpersonationCookie, needsCsrf: boolean): void {
    const maxAge = Math.max(1, Math.min(IMPERSONATION_MAX_AGE_SECONDS, Math.floor((value.expiresAt - Date.now()) / 1000)));
    store.set(IMPERSONATION_COOKIE, JSON.stringify(value), { ...base(), httpOnly: true, maxAge });
    if (needsCsrf) store.set(CSRF_COOKIE, randomUUID(), { ...base(), httpOnly: false, maxAge: SESSION_MAX_AGE_SECONDS });
}

/** "Exit impersonation" clears this cookie only; the person's own session stays. */
export function clearImpersonation(store: CookieWriter): void {
    expire(store, IMPERSONATION_COOKIE);
}

export function writeLastShop(store: CookieWriter, slug: string): void {
    store.set(LAST_SHOP_COOKIE, slug, { ...base(), httpOnly: true, maxAge: LAST_SHOP_MAX_AGE_SECONDS });
}

/** Drops the last-shop hint (the person left that shop). */
export function clearLastShop(store: CookieWriter): void {
    expire(store, LAST_SHOP_COOKIE);
}

export function writeInviteToken(store: CookieWriter, token: string): void {
    store.set(INVITE_COOKIE, token, { ...base(), httpOnly: true, maxAge: INVITE_MAX_AGE_SECONDS });
}

export function clearInviteToken(store: CookieWriter): void {
    expire(store, INVITE_COOKIE);
}

/** The dashboard welcome banner's facts after a signup handoff. */
export function writeWelcome(store: CookieWriter, payload: string): void {
    store.set(WELCOME_COOKIE, payload, { ...base(), httpOnly: true, maxAge: WELCOME_MAX_AGE_SECONDS });
}

/** Parses the session cookie; `null` for anything malformed. */
export function parseSession(raw: string | undefined): SessionCookie | null {
    if (!raw) return null;
    try {
        const parsed = JSON.parse(raw) as Partial<SessionCookie>;
        if (typeof parsed.token !== "string" || parsed.token.length === 0) return null;
        if (typeof parsed.accountId !== "number") return null;
        return {
            token: parsed.token,
            accountId: parsed.accountId,
            email: typeof parsed.email === "string" ? parsed.email : "",
            displayName: typeof parsed.displayName === "string" ? parsed.displayName : "",
        };
    } catch {
        return null;
    }
}

/** Parses the impersonation cookie; `null` when malformed or expired. */
export function parseImpersonation(raw: string | undefined, now: number = Date.now()): ImpersonationCookie | null {
    if (!raw) return null;
    try {
        const parsed = JSON.parse(raw) as Partial<ImpersonationCookie>;
        if (typeof parsed.token !== "string" || parsed.token.length === 0) return null;
        if (typeof parsed.shop !== "string" || typeof parsed.operatorId !== "number" || typeof parsed.expiresAt !== "number")
            return null;
        if (parsed.expiresAt <= now) return null;
        return { token: parsed.token, shop: parsed.shop, operatorId: parsed.operatorId, expiresAt: parsed.expiresAt };
    } catch {
        return null;
    }
}

/**
 * The bearer for a request on `shop`'s paths: the impersonation token when it is pinned to that
 * shop, else the person's own session token, else `null`.
 */
export function tokenForShop(
    session: SessionCookie | null,
    impersonation: ImpersonationCookie | null,
    shop: string,
): { token: string; impersonating: boolean } | null {
    if (impersonation !== null && impersonation.shop === shop) return { token: impersonation.token, impersonating: true };
    if (session !== null) return { token: session.token, impersonating: false };
    return null;
}
