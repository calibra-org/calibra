import createMiddleware from "next-intl/middleware";
import { NextRequest, NextResponse } from "next/server";

import { contentSecurityPolicy, createNonce, isConsentPath } from "#/lib/csp";
import { routing } from "#/lib/i18n/routing";
import { REQUEST_URL_HEADER } from "#/lib/tenant/constants";
import { legacyRedirectTarget } from "#/lib/tenant/legacy-redirect";

const handleI18n = createMiddleware(routing);

const DEV = process.env.NODE_ENV === "development";

/** Paths the app serves as-is on the admin host: route handlers, the SSE rewrite and static files. */
function isPassThrough(pathname: string): boolean {
    return (
        pathname === "/api" ||
        pathname.startsWith("/api/") ||
        pathname.startsWith("/_next/") ||
        pathname === "/__transmit" ||
        pathname.startsWith("/__transmit/") ||
        /^\/[^/]+\/__transmit(?:\/|$)/.test(pathname) ||
        /\/[^/]+\.[a-z0-9]+$/i.test(pathname)
    );
}

/**
 * The admin's request pipeline (`docs/multi-workspace.md` §5.2.2), in front of every request:
 *
 * 1. **An old per-shop host** (`<slug>.admin.<domain>`) answers before anything else: a 308 to
 *    `dashboard.<domain>/<slug>/<rest>` with the query kept (`legacyRedirectTarget`), the token landings
 *    and account pages to their root-level homes, a JSON 404 `E_MOVED` for stale API and SSE calls.
 *    No shop is looked up, so the redirect reveals nothing.
 * 2. **Route handlers, SSE and files** pass through untouched (they set their own headers).
 * 3. **Pages** get a fresh CSP nonce (request + response header, `#/lib/csp`) and the requested path
 *    in `x-admin-url`, which the server guards use as the sign-in page's `next`; then next-intl's
 *    locale routing (Persian unprefixed, English under `/en`).
 */
export default function proxy(request: NextRequest) {
    const legacy = legacyRedirectTarget({
        host: request.headers.get("host"),
        pathname: request.nextUrl.pathname,
        search: request.nextUrl.search,
        forwardedProto: request.headers.get("x-forwarded-proto"),
    });
    if (legacy !== null) {
        if (legacy.kind === "redirect") {
            return new NextResponse(null, {
                status: 308,
                headers: { location: legacy.location, "cache-control": "no-store", "referrer-policy": "no-referrer" },
            });
        }
        if (legacy.kind === "moved") {
            return NextResponse.json(
                { errors: [{ code: "E_MOVED", message: "The admin moved to one address." }] },
                { status: 404 },
            );
        }
        return new NextResponse(null, { status: 404 });
    }

    if (isPassThrough(request.nextUrl.pathname)) return NextResponse.next();

    const nonce = createNonce();
    const consent = isConsentPath(request.nextUrl.pathname);
    const policy = contentSecurityPolicy(nonce, DEV, consent ? { frameAncestors: "'none'" } : {});
    const headers = new Headers(request.headers);
    headers.set("x-nonce", nonce);
    headers.set("content-security-policy", policy);
    headers.set(REQUEST_URL_HEADER, `${request.nextUrl.pathname}${request.nextUrl.search}`);

    const response = handleI18n(new NextRequest(request.url, { headers, method: request.method }));
    response.headers.set("content-security-policy", policy);
    if (consent || /^\/(?:en\/)?invite(?:\/|$)/.test(request.nextUrl.pathname)) {
        response.headers.set("referrer-policy", "no-referrer");
    }
    return response;
}

export const config = {
    matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
