import { type NextRequest, NextResponse } from "next/server";

import { editorCookie, isSecureRequest } from "#/composer/runtime/editor-cookie";
import { continueTo, handoffFailed, type Interstitial } from "#/composer/runtime/interstitial";
import { apiOrigin } from "#/lib/api";
import { SHOPS_ROOT, TENANT_HEADER } from "#/lib/tenant/constants";
import { resolveHost, tenantRefFor } from "#/lib/tenant/resolve-host";

/** Which editor page each handoff page opens on. */
const PAGES = new Set(["home", "product", "listing"]);

function respond(view: Interstitial, status = 200): NextResponse {
    return new NextResponse(view.html, { status, headers: view.headers });
}

/**
 * `GET /__editor/start?t=cht_…` — the admin's "Customize shop" lands here. The one-time handoff token
 * is exchanged SERVER-SIDE with the API (the shop comes from this request's Host only), and the
 * editor session goes into the httpOnly, Secure, SameSite=Strict, host-only editor cookie. The
 * answer is a small same-origin page that navigates on to `/__editor` (see `interstitial.ts` for why
 * not a redirect). Every failure looks the same: "this link has expired".
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
    const token = request.nextUrl.searchParams.get("t") ?? "";
    const tenant = tenantRefFor(resolveHost(request.headers.get("host"), SHOPS_ROOT));
    if (!tenant || !/^cht_[A-Za-z0-9_-]{43}$/.test(token)) return respond(handoffFailed(), 400);

    let exchanged: { session_token: string; page: string } | null = null;
    try {
        const res = await fetch(`${apiOrigin()}/api/v1/composer/sessions`, {
            method: "POST",
            headers: {
                "content-type": "application/json",
                accept: "application/json",
                [TENANT_HEADER]: tenant,
                "x-forwarded-for": request.headers.get("x-forwarded-for") ?? "",
            },
            body: JSON.stringify({ token }),
            cache: "no-store",
            signal: AbortSignal.timeout(10_000),
        });
        if (res.status === 201) exchanged = ((await res.json()) as { data: { session_token: string; page: string } }).data;
    } catch {
        exchanged = null;
    }
    if (!exchanged) return respond(handoffFailed(), 410);

    const page = PAGES.has(exchanged.page) ? exchanged.page : "home";
    const response = respond(continueTo(`/__editor?page=${page}`));
    const { name, ...attributes } = editorCookie(isSecureRequest(request.headers.get("x-forwarded-proto")));
    response.cookies.set(name, exchanged.session_token, attributes);
    return response;
}
