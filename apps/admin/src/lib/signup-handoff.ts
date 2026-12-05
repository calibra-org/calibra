import { NextResponse } from "next/server";

import { CSRF_COOKIE, SECURE_COOKIES, SESSION_COOKIE, WELCOME_COOKIE } from "#/lib/cookie-names";

/**
 * The signup handoff's response logic (P8.5), kept free of server-only modules so it is unit tested:
 * the route handler at `app/api/signup-handoff/route.ts` resolves the shop from its Host, wires the
 * API exchange, and hands both in here.
 *
 * Right after self-serve signup the marketing page sends the browser to
 * `<slug>.admin.<domain>/api/signup-handoff?code=sgh_…`. The one-time code (120 seconds, bound to
 * this shop) is exchanged server-side for a normal owner token, and the session + CSRF cookies are
 * written exactly as `loginAction` writes them. Every answer is `no-store` and `no-referrer`, so the
 * code never reaches a cache or the next page's `Referer`.
 */

/** Same lifetime as a password sign-in (`loginAction`): 7 days. */
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;

/** The welcome banner's facts live just long enough for the first dashboard render. */
export const WELCOME_MAX_AGE_SECONDS = 60 * 10;

export const DASHBOARD_WELCOME_PATH = "/dashboard?welcome=1";
export const LOGIN_FROM_SIGNUP_PATH = "/login?from=signup";

/** What a successful exchange yields. */
export interface HandoffSession {
    token: string;
    userId: number;
    email: string | null;
    displayName: string | null;
    shopName: string;
    ownerPhoneMasked: string | null;
}

/** Trades a code for a session on `tenant`; `null` for an unknown, spent, expired or refused code. */
export type HandoffExchange = (code: string, tenant: string) => Promise<HandoffSession | null>;

/** The banner's payload in {@link WELCOME_COOKIE}. */
export interface WelcomeFacts {
    shop: string;
    phone: string | null;
}

/**
 * A speculative or preview fetch: `Sec-Purpose: prefetch` (Chromium prefetch / prerender), the older
 * `Purpose: prefetch`, or `X-Purpose: preview` (Safari). Such a request must not spend the code.
 */
export function isPrefetchRequest(headers: { get(name: string): string | null }): boolean {
    const purpose = `${headers.get("sec-purpose") ?? ""} ${headers.get("purpose") ?? ""} ${headers.get("x-purpose") ?? ""}`;
    return /\b(prefetch|preview|prerender)\b/i.test(purpose);
}

/** `no-store` + `no-referrer` on every answer of the route. */
function harden<T extends NextResponse>(response: T): T {
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("Referrer-Policy", "no-referrer");
    return response;
}

/** The cookie-ready welcome payload, or `null` when the shop name is unknown. */
export function encodeWelcome(facts: WelcomeFacts): string | null {
    if (facts.shop.trim().length === 0) return null;
    return JSON.stringify({ shop: facts.shop.slice(0, 120), phone: facts.phone });
}

/** Parses {@link WELCOME_COOKIE}; `null` for anything malformed. */
export function decodeWelcome(raw: string | undefined): WelcomeFacts | null {
    if (!raw) return null;
    try {
        const parsed = JSON.parse(raw) as Partial<WelcomeFacts>;
        if (typeof parsed.shop !== "string" || parsed.shop.length === 0) return null;
        return { shop: parsed.shop, phone: typeof parsed.phone === "string" ? parsed.phone : null };
    } catch {
        return null;
    }
}

export interface SignupHandoffInput {
    code: string | null;
    tenant: string | null;
    /** The origin the browser used (behind the edge, from `X-Forwarded-Host` / `-Proto`). */
    origin: string;
    headers: { get(name: string): string | null };
    exchange: HandoffExchange;
    /** A fresh double-submit CSRF value (injectable for tests). */
    csrfToken: string;
}

/**
 * The route's whole decision: prefetch → 204 (nothing spent); no code, no shop on this Host, or a
 * failed exchange → `/login?from=signup` (the phone sign-in hint); success → the session + CSRF
 * cookies and `/dashboard?welcome=1`.
 */
export async function signupHandoffResponse(input: SignupHandoffInput): Promise<NextResponse> {
    if (isPrefetchRequest(input.headers)) return harden(new NextResponse(null, { status: 204 }));

    const login = new URL(LOGIN_FROM_SIGNUP_PATH, input.origin);
    const code = input.code?.trim() ?? "";
    if (code.length === 0 || code.length > 80 || input.tenant === null) return harden(NextResponse.redirect(login, 303));

    const session = await input.exchange(code, input.tenant);
    if (session === null) return harden(NextResponse.redirect(login, 303));

    const displayName = session.displayName ?? session.email ?? session.ownerPhoneMasked ?? session.shopName;
    const payload = {
        token: session.token,
        userId: session.userId,
        email: session.email ?? "",
        displayName,
        tenantSlug: input.tenant,
    };

    const response = harden(NextResponse.redirect(new URL(DASHBOARD_WELCOME_PATH, input.origin), 303));
    const base = { path: "/", secure: SECURE_COOKIES, sameSite: "lax" as const };
    response.cookies.set(SESSION_COOKIE, JSON.stringify(payload), { ...base, httpOnly: true, maxAge: SESSION_MAX_AGE_SECONDS });
    /** Companion CSRF token, readable by client JS so mutation helpers can echo it back. */
    response.cookies.set(CSRF_COOKIE, input.csrfToken, { ...base, httpOnly: false, maxAge: SESSION_MAX_AGE_SECONDS });
    const welcome = encodeWelcome({ shop: session.shopName, phone: session.ownerPhoneMasked });
    if (welcome !== null) {
        response.cookies.set(WELCOME_COOKIE, welcome, { ...base, httpOnly: true, maxAge: WELCOME_MAX_AGE_SECONDS });
    }
    return response;
}
