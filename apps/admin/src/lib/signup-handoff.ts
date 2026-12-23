import { NextResponse } from "next/server";

import { type SessionCookie, writeLastShop, writeSession, writeWelcome } from "#/lib/session-cookies";

/**
 * The signup handoff's response logic (`docs/multi-workspace.md` §5.2), kept free of server-only
 * modules so it is unit tested: the route handler at `app/api/signup-handoff/route.ts` wires the API
 * exchange, the cookies it reads and the copy, and hands them in here.
 *
 * Right after self-serve signup the marketing page sends the browser to
 * `dashboard.<domain>/api/signup-handoff?code=sgh_…`. The one-time code (120 seconds, global) is
 * exchanged server-side for an account token plus the new shop; the session + CSRF cookies are
 * written exactly as `loginAction` writes them, and the browser lands on `/<shop>/dashboard?welcome=1`.
 * Every answer is `no-store` and `no-referrer`, so the code never reaches a cache or a `Referer`.
 *
 * **Login CSRF guard.** On one host the session is global, so a planted `?code=` link would replace
 * a signed-in person's whole session. Whose code it is cannot be known before spending it, so when
 * the browser already holds a session the GET does not exchange: it answers a small confirm page
 * whose POST form (double-submit CSRF checked) performs the exchange. Signed-out browsers exchange
 * directly.
 */

export const LOGIN_FROM_SIGNUP_PATH = "/login?from=signup";

/** A raw code must look like the API's (`sgh_` + 43 base64url characters) before it is used. */
const CODE_RE = /^sgh_[A-Za-z0-9_-]{20,80}$/;

/** What a successful exchange yields. */
export interface HandoffSession {
    token: string;
    accountId: number;
    email: string | null;
    displayName: string | null;
    /** The new shop's slug and name. */
    shop: string;
    shopName: string;
    ownerPhoneMasked: string | null;
    /** The shop was just created; `false` when a proved phone entered a shop it already had. */
    newShop: boolean;
}

/** Trades a code for a session; `null` for an unknown, spent, expired or refused code. */
export type HandoffExchange = (code: string) => Promise<HandoffSession | null>;

/** What the first dashboard view says about this sign-in, in the welcome cookie. */
export interface WelcomeFacts {
    shop: string;
    phone: string | null;
    /** A shop created moments ago, as opposed to one the person came back to. */
    isNew: boolean;
}

/** The confirm page's copy (from the `SignupHandoff` catalog, in Persian). */
export interface InterstitialCopy {
    lang: string;
    dir: "rtl" | "ltr";
    title: string;
    body: string;
    proceed: string;
    cancel: string;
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
    return JSON.stringify({ shop: facts.shop.slice(0, 120), phone: facts.phone, is_new: facts.isNew });
}

/** Parses the welcome cookie; `null` for anything malformed. */
export function decodeWelcome(raw: string | undefined): WelcomeFacts | null {
    if (!raw) return null;
    try {
        const parsed = JSON.parse(raw) as { shop?: unknown; phone?: unknown; is_new?: unknown };
        if (typeof parsed.shop !== "string" || parsed.shop.length === 0) return null;
        return {
            shop: parsed.shop,
            phone: typeof parsed.phone === "string" ? parsed.phone : null,
            isNew: parsed.is_new === true,
        };
    } catch {
        return null;
    }
}

function escapeHtml(value: string): string {
    return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export interface SignupHandoffInput {
    method: "GET" | "POST";
    /** `?code=` on a GET, the form's `code` on a POST. */
    code: string | null;
    /** The origin the browser used (behind the edge, from `X-Forwarded-Host` / `-Proto`). */
    origin: string;
    headers: { get(name: string): string | null };
    exchange: HandoffExchange;
    /** The browser's current session, if any (the login CSRF guard). */
    session: SessionCookie | null;
    /** The CSRF cookie and, on a POST, the form's echo of it. */
    csrfCookie: string | null;
    csrfForm: string | null;
    /** A fresh double-submit CSRF value for the new session (injectable for tests). */
    csrfToken: string;
    copy: InterstitialCopy;
}

/** The confirm page shown to a signed-in browser before a code replaces its session. */
function interstitial(input: SignupHandoffInput, code: string): NextResponse {
    const { copy } = input;
    const html = `<!DOCTYPE html>
<html lang="${escapeHtml(copy.lang)}" dir="${copy.dir}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>${escapeHtml(copy.title)}</title>
<style>body{font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:#fafafa;color:#18181b}main{max-width:26rem;padding:1.5rem;border:1px solid #e4e4e7;border-radius:.75rem;background:#fff}h1{font-size:1rem;margin:0 0 .5rem}p{font-size:.875rem;line-height:1.6;color:#52525b;margin:0 0 1rem}form{display:flex;gap:.5rem;flex-wrap:wrap}button,a{font:inherit;font-size:.875rem;padding:.5rem .875rem;border-radius:.5rem;border:1px solid #e4e4e7;background:#fff;color:inherit;text-decoration:none;cursor:pointer}button{background:#6d28d9;border-color:#6d28d9;color:#fff}</style>
</head>
<body><main><h1>${escapeHtml(copy.title)}</h1><p>${escapeHtml(copy.body)}</p>
<form method="post" action="/api/signup-handoff"><input type="hidden" name="code" value="${escapeHtml(code)}"><input type="hidden" name="csrf" value="${escapeHtml(input.csrfCookie ?? "")}"><button type="submit">${escapeHtml(copy.proceed)}</button><a href="/">${escapeHtml(copy.cancel)}</a></form>
</main></body></html>`;
    return harden(new NextResponse(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } }));
}

/**
 * The route's whole decision: a prefetch → 204 (nothing spent); no or malformed code, a failed
 * exchange, or a POST whose CSRF echo does not match → `/login?from=signup`; a GET while signed in →
 * the confirm page; otherwise the session + CSRF + last-shop + welcome cookies and
 * `/<shop>/dashboard?welcome=1`.
 */
export async function signupHandoffResponse(input: SignupHandoffInput): Promise<NextResponse> {
    if (input.method === "GET" && isPrefetchRequest(input.headers)) return harden(new NextResponse(null, { status: 204 }));

    const login = new URL(LOGIN_FROM_SIGNUP_PATH, input.origin);
    const code = input.code?.trim() ?? "";
    if (!CODE_RE.test(code)) return harden(NextResponse.redirect(login, 303));

    if (input.method === "POST") {
        const echoed = input.csrfForm ?? "";
        if (input.csrfCookie === null || input.csrfCookie.length === 0 || echoed !== input.csrfCookie) {
            return harden(NextResponse.redirect(login, 303));
        }
    } else if (input.session !== null) {
        return interstitial(input, code);
    }

    const session = await input.exchange(code);
    if (session === null) return harden(NextResponse.redirect(login, 303));

    const displayName = session.displayName ?? session.email ?? session.ownerPhoneMasked ?? session.shopName;
    const response = harden(
        NextResponse.redirect(new URL(`/${encodeURIComponent(session.shop)}/dashboard?welcome=1`, input.origin), 303),
    );
    writeSession(
        response.cookies,
        { token: session.token, accountId: session.accountId, email: session.email ?? "", displayName },
        input.csrfToken,
    );
    writeLastShop(response.cookies, session.shop);
    const welcome = encodeWelcome({ shop: session.shopName, phone: session.ownerPhoneMasked, isNew: session.newShop });
    if (welcome !== null) writeWelcome(response.cookies, welcome);
    return response;
}
